package br.com.temandei.requests.internal;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.clients.ClientDirectory;
import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;
import br.com.temandei.templates.TemplateCatalog;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Recorrencia mensal: no dia combinado, cria a solicitacao do modelo para cada cliente ativo (ou so os de uma etiqueta).
 * <p>
 * Idempotente por (recorrencia, competencia, cliente): o job pode rodar a cada 30 segundos, cair no meio e voltar, que cada
 * cliente recebe a solicitacao do mes uma unica vez. A reserva e a criacao ficam na mesma transacao; se a criacao falha, a
 * reserva volta junto e o motivo e anotado numa transacao a parte (sem contato, cliente arquivado...).
 */
@Service
class RecurrenceService {

    private static final Logger LOG = LoggerFactory.getLogger(RecurrenceService.class);
    private static final int TITLE_MAX = 200;

    private final ReminderStore store;
    private final RequestService requests;
    private final ClientDirectory clients;
    private final TemplateCatalog templates;
    private final RequestStore requestStore;
    private final TransactionTemplate tx;
    private final Clock clock;

    RecurrenceService(ReminderStore store, RequestService requests, ClientDirectory clients, TemplateCatalog templates,
                      RequestStore requestStore, PlatformTransactionManager txManager, Clock clock) {
        this.store = store;
        this.requests = requests;
        this.clients = clients;
        this.templates = templates;
        this.requestStore = requestStore;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    // ------------------------------------------------------------------------- job

    /** Roda as recorrencias do mes que ja chegaram no dia combinado (depois das 8h do fuso do escritorio). */
    void run(UUID office) {
        EscritorioId officeId = EscritorioId.of(office);
        ZoneId zone = tx.execute(status -> requestStore.officeZone(office));
        ZonedDateTime local = clock.instant().atZone(zone);
        if (local.getHour() < store.officeWindow(office).start()) {
            return;
        }
        LocalDate today = local.toLocalDate();
        String competence = YearMonth.from(today).toString();
        List<ReminderStore.RecurrenceRow> due = tx.execute(status -> store.dueRecurrences(office, competence, today.getDayOfMonth()));
        for (ReminderStore.RecurrenceRow recurrence : due == null ? List.<ReminderStore.RecurrenceRow>of() : due) {
            try {
                runOne(office, officeId, recurrence, competence, today);
            } catch (RuntimeException e) {
                LOG.error("Falha na recorrencia {} do escritorio {}", recurrence.id(), office, e);
            }
        }
    }

    private void runOne(UUID office, EscritorioId officeId, ReminderStore.RecurrenceRow recurrence, String competence,
                        LocalDate today) {
        TemplateCatalog.Template template = tx.execute(status -> templates.find(officeId, recurrence.modeloId()).orElse(null));
        if (template == null) {
            LOG.warn("Recorrencia {} aponta para um modelo que nao existe mais; mes {} ignorado", recurrence.id(), competence);
            tx.executeWithoutResult(status -> store.closeCompetence(office, recurrence.id(), competence));
            return;
        }
        List<UUID> clientIds = tx.execute(status -> clients.activeClientIds(officeId, recurrence.etiqueta()));
        LocalDate deadline = today.plusDays(recurrence.prazoDias());
        String label = String.format("%02d/%d", today.getMonthValue(), today.getYear());
        for (UUID clientId : clientIds == null ? List.<UUID>of() : clientIds) {
            try {
                tx.executeWithoutResult(status -> createFor(office, officeId, recurrence, competence, clientId, template, deadline,
                        label));
            } catch (ApiException e) {
                tx.executeWithoutResult(status -> {
                    if (store.claimExecution(office, recurrence.id(), competence, clientId)) {
                        store.finishExecution(office, recurrence.id(), competence, clientId, null, e.code());
                    }
                });
            }
        }
        tx.executeWithoutResult(status -> store.closeCompetence(office, recurrence.id(), competence));
    }

    private void createFor(UUID office, EscritorioId officeId, ReminderStore.RecurrenceRow recurrence, String competence,
                           UUID clientId, TemplateCatalog.Template template, LocalDate deadline, String label) {
        if (!store.claimExecution(office, recurrence.id(), competence, clientId)) {
            return; // este cliente ja recebeu a solicitacao deste mes
        }
        ClientDirectory.Client client = clients.find(officeId, clientId).orElse(null);
        Optional<ClientDirectory.Contact> contact = client == null ? Optional.empty() : client.mainContact();
        if (client == null || contact.isEmpty()) {
            store.finishExecution(office, recurrence.id(), competence, clientId, null, "SEM_CONTATO");
            return;
        }
        String base = recurrence.nome() != null && !recurrence.nome().isBlank() ? recurrence.nome() : template.nome();
        String title = base + " — " + client.nome() + " (" + label + ")";
        if (title.length() > TITLE_MAX) {
            title = title.substring(0, TITLE_MAX);
        }
        RequestWithLink created = requests.createFor(office, null, "SISTEMA", new CreateRequestInput(clientId,
                contact.get().id(), template.id(), title, deadline, null, null));
        store.finishExecution(office, recurrence.id(), competence, clientId, created.solicitacao().id(), null);
    }

    // ------------------------------------------------------------------- tela do escritorio

    List<RecurrenceView> list(AuthenticatedUser user) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> store.recurrences(office).stream()
                .map(r -> view(office, r)).toList()));
    }

    RecurrenceView create(AuthenticatedUser user, RecurrenceInput input) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            requireTemplate(office, input.modeloId());
            UUID id = UUID.randomUUID();
            store.insertRecurrence(office, id, input.modeloId(), blankToNull(input.nome()), blankToNull(input.etiqueta()),
                    input.diaDoMes(), input.prazoDias());
            return view(office, store.findRecurrence(office, id).orElseThrow());
        }));
    }

    RecurrenceView update(AuthenticatedUser user, UUID id, RecurrenceInput input) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            requireTemplate(office, input.modeloId());
            ReminderStore.RecurrenceRow current = store.findRecurrence(office, id).orElseThrow(
                    () -> ApiException.notFound("RECORRENCIA_NAO_ENCONTRADA", "Recorrência não encontrada."));
            store.updateRecurrence(office, id, blankToNull(input.nome()), blankToNull(input.etiqueta()), input.diaDoMes(),
                    input.prazoDias(), input.ativa() == null ? current.ativa() : input.ativa());
            return view(office, store.findRecurrence(office, id).orElseThrow());
        }));
    }

    void delete(AuthenticatedUser user, UUID id) {
        UUID office = user.escritorioId();
        inOffice(office, () -> tx.execute(status -> {
            if (!store.deleteRecurrence(office, id)) {
                throw ApiException.notFound("RECORRENCIA_NAO_ENCONTRADA", "Recorrência não encontrada.");
            }
            return null;
        }));
    }

    private void requireTemplate(UUID office, UUID templateId) {
        if (templates.find(EscritorioId.of(office), templateId).isEmpty()) {
            throw ApiException.notFound("MODELO_NAO_ENCONTRADO", "Modelo não encontrado.");
        }
    }

    private RecurrenceView view(UUID office, ReminderStore.RecurrenceRow r) {
        String templateName = templates.find(EscritorioId.of(office), r.modeloId()).map(TemplateCatalog.Template::nome).orElse(null);
        return new RecurrenceView(r.id(), r.nome(), r.modeloId(), templateName, r.etiqueta(), r.diaDoMes(), r.prazoDias(),
                r.ativa(), r.ultimaCompetencia());
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static <T> T inOffice(UUID office, java.util.function.Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }
}
