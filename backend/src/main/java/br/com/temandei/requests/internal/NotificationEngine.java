package br.com.temandei.requests.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.clients.ClientDirectory;
import br.com.temandei.identity.OfficeUsers;
import br.com.temandei.notifications.EmailSender;
import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.requests.internal.StateMachines.ItemStatus;
import br.com.temandei.requests.internal.StateMachines.RequestStatus;
import br.com.temandei.shared.config.PublicUrls;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.TenantContext;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * O motor das notificacoes automaticas. A cada passada descobre quais escritorios tem trabalho (consulta do sistema, so ids) e,
 * escritorio por escritorio e com o RLS ligado, faz quatro coisas: envia os lembretes vencidos, envia a fila de avisos ao
 * escritorio (cliente terminou, resumo diario, cliente que nao respondeu), enfileira o resumo das 8h e roda a recorrencia mensal.
 * <p>
 * O ponto central da seguranca de envio: um lembrete e REAVALIADO na hora de sair. Nada que foi decidido na criacao da
 * solicitacao vale cegamente; se o cliente ja enviou tudo, se a solicitacao foi pausada, se o contato pediu para parar, se o
 * e-mail devolveu, se nao e dia util ou ja passou das 20h, o envio muda de rumo (cancela, pula ou reagenda).
 * <p>
 * Cada lote le as linhas com {@code FOR UPDATE SKIP LOCKED} dentro de uma transacao: duas instancias (ou uma passada que
 * demorou) nunca enviam o mesmo lembrete duas vezes. O ShedLock, no {@link NotificationJob}, ja evita as duas rodarem juntas;
 * o SKIP LOCKED e a segunda barreira.
 */
@Service
class NotificationEngine {

    private static final Logger LOG = LoggerFactory.getLogger(NotificationEngine.class);
    private static final int BATCH = 20;
    private static final int MAX_BATCHES = 50;
    private static final Duration WEEK = Duration.ofDays(7);
    private static final Duration RETRY_BASE = Duration.ofMinutes(15);

    private final ReminderStore store;
    private final RequestStore requests;
    private final RequestSupport support;
    private final ClientDirectory clients;
    private final OfficeUsers officeUsers;
    private final NoticeTexts texts;
    private final LinkTokens tokens;
    private final BusinessCalendar calendar;
    private final EmailSender sender;
    private final PublicUrls urls;
    private final RecurrenceService recurrence;
    private final RetentionService retention;
    private final br.com.temandei.billing.PlanGuard planGuard;
    private final RetentionStore retentionStore;
    private final OnboardingService onboarding;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final int weeklyLimit;
    private final int maxAttempts;

    NotificationEngine(ReminderStore store, RequestStore requests, RequestSupport support, ClientDirectory clients,
                       OfficeUsers officeUsers, NoticeTexts texts, LinkTokens tokens, BusinessCalendar calendar,
                       EmailSender sender, PublicUrls urls, RecurrenceService recurrence, RetentionService retention,
                       br.com.temandei.billing.PlanGuard planGuard, RetentionStore retentionStore, OnboardingService onboarding,
                       PlatformTransactionManager txManager, Clock clock,
                       @Value("${temandei.reminders.weekly-limit:5}") int weeklyLimit,
                       @Value("${temandei.reminders.max-attempts:3}") int maxAttempts) {
        this.store = store;
        this.requests = requests;
        this.support = support;
        this.clients = clients;
        this.officeUsers = officeUsers;
        this.texts = texts;
        this.tokens = tokens;
        this.calendar = calendar;
        this.sender = sender;
        this.urls = urls;
        this.recurrence = recurrence;
        this.retention = retention;
        this.planGuard = planGuard;
        this.retentionStore = retentionStore;
        this.onboarding = onboarding;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.weeklyLimit = weeklyLimit;
        this.maxAttempts = maxAttempts;
    }

    /** Uma passada completa. Falha em um escritorio nao impede os outros. */
    void runOnce() {
        Instant now = clock.instant();
        java.util.Set<UUID> offices = new java.util.LinkedHashSet<>(store.officesWithWork(now));
        offices.addAll(retentionStore.officesWithRetentionWork(now));
        for (UUID office : offices) {
            try {
                processOffice(office);
            } catch (RuntimeException e) {
                LOG.error("Falha ao processar as notificacoes do escritorio {}", office, e);
            }
        }
        retention.purgeDue();
    }

    void processOffice(UUID office) {
        TenantContext.runAs(EscritorioId.of(office), () -> {
            // escritorio cancelado, ou com a assinatura atrasada/cancelada, so le e exporta: nada de lembretes, resumo ou recorrencia
            boolean writable = Boolean.TRUE.equals(tx.execute(status -> planGuard.isWritable(EscritorioId.of(office))));
            if (!retention.isCancelled(office) && writable) {
                sendDueReminders(office);
                queueDailySummary(office);
                queueOnboarding(office);
                recurrence.run(office);
            }
            retention.run(office);
            sendQueue(office);
        });
    }

    // ------------------------------------------------------------------------------ lembretes

    private void sendDueReminders(UUID office) {
        for (int batch = 0; batch < MAX_BATCHES; batch++) {
            Integer handled = tx.execute(status -> {
                Instant now = clock.instant();
                List<ReminderStore.ReminderRow> due = store.lockDue(office, now, BATCH);
                for (ReminderStore.ReminderRow reminder : due) {
                    handle(office, reminder, now);
                }
                return due.size();
            });
            if (handled == null || handled < BATCH) {
                return;
            }
        }
    }

    private void handle(UUID office, ReminderStore.ReminderRow reminder, Instant now) {
        RequestStore.RequestRow request = requests.findRequest(office, reminder.solicitacaoId()).orElse(null);
        if (request == null) {
            store.finishReminder(office, reminder.id(), "CANCELADO", "SEM_SOLICITACAO", now);
            return;
        }
        if (request.status().equals(RequestStatus.COMPLETA.name()) || request.status().equals(RequestStatus.CONCLUIDA.name())) {
            store.finishReminder(office, reminder.id(), "CANCELADO", "COMPLETA", now);
            return;
        }
        if (request.status().equals(RequestStatus.ENCERRADA.name())) {
            store.finishReminder(office, reminder.id(), "CANCELADO", "ENCERRADA", now);
            return;
        }
        List<RequestStore.ItemRow> waiting = requests.items(office, request.id()).stream()
                .filter(NotificationEngine::waitingForClient).toList();
        boolean mustAct = waiting.stream().anyMatch(i -> i.obrigatorio() || i.status().equals(ItemStatus.CORRECAO_PEDIDA.name()));
        if (!mustAct) {
            // so sobraram opcionais: nao se incomoda o cliente por isso
            store.finishReminder(office, reminder.id(), "CANCELADO", "NADA_PENDENTE", now);
            return;
        }
        if (store.isPaused(office, request.id())) {
            store.finishReminder(office, reminder.id(), "PULADO", "PAUSADA", now);
            return;
        }
        if (store.supersededByLater(office, request.id(), reminder.ordem(), now)) {
            // depois de uma queda ou de um fim de semana, varios passos vencem juntos: vai so o mais recente
            store.finishReminder(office, reminder.id(), "PULADO", "SUBSTITUIDO", now);
            return;
        }

        ZoneId zone = requests.officeZone(office);
        ReminderStore.Window window = store.officeWindow(office);
        ZonedDateTime local = now.atZone(zone);
        LocalDate day = local.toLocalDate();
        boolean businessDay = calendar.isBusinessDay(day);
        int hour = local.getHour();
        if (!businessDay || hour < window.start() || hour >= window.end()) {
            LocalDate next = businessDay && hour < window.start() ? day : calendar.onOrAfter(day.plusDays(1));
            store.rescheduleReminder(office, reminder.id(), ReminderPlanner.sendAt(next, zone, window.sendHour()),
                    reminder.tentativas(), "FORA_DA_JANELA");
            return;
        }

        ClientDirectory.Contact contact = Optional.ofNullable(request.contatoId())
                .flatMap(id -> clients.find(EscritorioId.of(office), request.clienteId()).flatMap(c -> c.contact(id)))
                .orElse(null);
        String skip = contact == null ? "SEM_CONTATO"
                : contact.recusouMensagens() ? "CONTATO_RECUSOU"
                : contact.emailInvalido() ? "EMAIL_INVALIDO"
                : contact.canReceiveEmail() ? null : "SEM_EMAIL";
        if (skip != null) {
            store.finishReminder(office, reminder.id(), "PULADO", skip, now);
            alertOffice(office, request, reminder, day);
            return;
        }
        String link = activeLink(office, request.id(), now);
        if (link == null && requests.activeLink(office, request.id(), now).isEmpty()) {
            // o escritorio revogou o link (ou ele venceu): lembrar o cliente de um link morto so atrapalha
            store.finishReminder(office, reminder.id(), "PULADO", "SEM_LINK", now);
            return;
        }
        if (store.remindersSentTo(office, contact.id(), now.minus(WEEK)) >= weeklyLimit) {
            if (reminder.programadoPara().isBefore(now.minus(WEEK))) {
                store.finishReminder(office, reminder.id(), "PULADO", "LIMITE_SEMANAL", now);
            } else {
                store.rescheduleReminder(office, reminder.id(),
                        ReminderPlanner.sendAt(calendar.onOrAfter(day.plusDays(1)), zone, window.sendHour()),
                        reminder.tentativas(), "LIMITE_SEMANAL");
            }
            return;
        }

        boolean first = reminder.referencia().equals("INICIO") && reminder.dias() == 0;
        List<NoticeTexts.Line> lines = waiting.stream()
                .map(i -> new NoticeTexts.Line(i.titulo(), i.obrigatorio(),
                        i.status().equals(ItemStatus.CORRECAO_PEDIDA.name()) ? i.motivoCorrecao() : null))
                .toList();
        String officeName = requests.officeName(office);
        EmailMessage message = texts.reminder(NoticeTexts.Stage.of(first, day, request.prazo()), officeName,
                request.clienteNome(), request.contatoNome(), contact.email(), request.titulo(), request.prazo(), lines, link);
        String reply = replyTo(office, request.id());
        // quem quiser parar de receber escreve para o escritorio, que marca o contato como "recusou mensagens"
        message = message.withSender(senderName(office, officeName), reply).withListUnsubscribe(reply);
        try {
            String providerId = sender.send(message);
            store.recordSent(office, request.id(), reminder.id(), "LEMBRETE", contact.id(), null, contact.email(), providerId, now);
            store.finishReminder(office, reminder.id(), "ENVIADO", null, now);
            support.event(office, request.id(), "LEMBRETE_ENVIADO", "SISTEMA", null,
                    Map.of("passo", reminder.ordem(), "canal", "EMAIL", "itens", lines.size()));
            alertOffice(office, request, reminder, day);
        } catch (RuntimeException e) {
            int attempts = reminder.tentativas() + 1;
            LOG.warn("Falha ao enviar o lembrete {} (tentativa {}): {}", reminder.id(), attempts, e.getClass().getSimpleName());
            store.insertShipment(office, request.id(), reminder.id(), "LEMBRETE", contact.id(), null, contact.email(), null, "FALHOU");
            if (attempts >= maxAttempts) {
                store.finishReminder(office, reminder.id(), "FALHOU", "ERRO_ENVIO", now);
            } else {
                store.rescheduleReminder(office, reminder.id(), now.plus(RETRY_BASE.multipliedBy(1L << (attempts - 1))), attempts,
                        "ERRO_ENVIO");
            }
        }
    }

    /** Passo marcado para alertar o contador: ele fica sabendo que o cliente nao respondeu a nada disso. */
    private void alertOffice(UUID office, RequestStore.RequestRow request, ReminderStore.ReminderRow reminder, LocalDate day) {
        if (!reminder.alertaContador()) {
            return;
        }
        UUID creator = store.creatorOf(office, request.id()).orElse(null);
        List<OfficeUsers.UserContact> recipients = creator != null
                ? officeUsers.find(EscritorioId.of(office), creator).map(List::of).orElse(List.of())
                : officeUsers.forCompletionNotice(EscritorioId.of(office));
        for (OfficeUsers.UserContact user : recipients) {
            store.insertShipment(office, request.id(), reminder.id(), "ALERTA_CONTADOR", null, user.id(), user.email(), day,
                    "PENDENTE");
        }
    }

    private static boolean waitingForClient(RequestStore.ItemRow item) {
        return item.status().equals(ItemStatus.PENDENTE.name()) || item.status().equals(ItemStatus.CORRECAO_PEDIDA.name());
    }

    /** O link ativo refeito a partir do segredo; nulo se nao ha link ativo ou se ele e de antes desta regra (nao refazivel). */
    private String activeLink(UUID office, UUID requestId, Instant now) {
        return requests.activeLink(office, requestId, now).map(link -> {
            String token = tokens.tokenFor(link.id());
            return requests.isActiveToken(office, requestId, LinkTokens.hash(token), now) ? urls.requestLink(token) : null;
        }).orElse(null);
    }

    private String senderName(UUID office, String officeName) {
        return store.officeSender(office).map(ReminderStore.SenderRow::nome).filter(n -> n != null && !n.isBlank())
                .orElse(officeName);
    }

    /** Respostas vao para o endereco do escritorio, se configurado, ou para quem criou a solicitacao. */
    private String replyTo(UUID office, UUID requestId) {
        String configured = store.officeSender(office).map(ReminderStore.SenderRow::responderPara).orElse(null);
        if (configured != null && !configured.isBlank()) {
            return configured;
        }
        return store.creatorOf(office, requestId)
                .flatMap(id -> officeUsers.find(EscritorioId.of(office), id)).map(OfficeUsers.UserContact::email).orElse(null);
    }

    // ------------------------------------------------------------------------- resumo diario

    /** Um resumo por usuario por dia util, depois das 8h. Em dia sem expediente o marcador entra como ignorado. */
    private void queueDailySummary(UUID office) {
        tx.executeWithoutResult(status -> {
            ZoneId zone = requests.officeZone(office);
            ZonedDateTime local = clock.instant().atZone(zone);
            if (local.getHour() < store.officeWindow(office).start()) {
                return;
            }
            LocalDate day = local.toLocalDate();
            String initial = calendar.isBusinessDay(day) ? "PENDENTE" : "IGNORADO";
            for (OfficeUsers.UserContact user : officeUsers.forDailySummary(EscritorioId.of(office))) {
                store.insertDailySummary(office, user.id(), user.email(), day, initial);
            }
        });
    }

    // --------------------------------------------------------------------------------- onboarding

    /**
     * E-mails dos dias 0, 1, 3, 7 e 12 depois do cadastro, um por administrador. O dia 0 sai na hora; os demais, dentro do horario
     * de envio do escritorio. Cada passo vale por 2 dias (a boas-vindas, por 1): se o servico ficou parado, o e-mail atrasado ainda sai, mas um muito
     * velho nao (quem tem conta antiga nao recebe a sequencia toda de uma vez). O conteudo e decidido na hora de enviar.
     */
    private void queueOnboarding(UUID office) {
        tx.executeWithoutResult(status -> {
            Instant now = clock.instant();
            Instant created = requests.officeCreatedAt(office);
            ZonedDateTime local = now.atZone(requests.officeZone(office));
            ReminderStore.Window window = store.officeWindow(office);
            boolean inWindow = local.getHour() >= window.start() && local.getHour() < window.end();
            for (int step : OnboardingService.EMAIL_DAYS) {
                Instant due = created.plus(Duration.ofDays(step));
                if (now.isBefore(due) || !now.isBefore(due.plus(Duration.ofDays(step == 0 ? 1 : 2))) || (step > 0 && !inWindow)) {
                    continue;
                }
                for (OfficeUsers.UserContact user : officeUsers.forOnboarding(EscritorioId.of(office))) {
                    store.insertOnboarding(office, user.id(), user.email(), step);
                }
            }
        });
    }

    // ------------------------------------------------------------------------ fila de avisos

    private void sendQueue(UUID office) {
        for (int batch = 0; batch < MAX_BATCHES; batch++) {
            Integer handled = tx.execute(status -> {
                Instant now = clock.instant();
                List<ReminderStore.ShipmentRow> queue = store.lockQueue(office, BATCH);
                for (ReminderStore.ShipmentRow shipment : queue) {
                    deliver(office, shipment, now);
                }
                return queue.size();
            });
            if (handled == null || handled < BATCH) {
                return;
            }
        }
    }

    private void deliver(UUID office, ReminderStore.ShipmentRow shipment, Instant now) {
        try {
            EmailMessage message = build(office, shipment);
            if (message == null) {
                store.finishShipment(office, shipment.id(), "IGNORADO", null, null, now);
                return;
            }
            String providerId = sender.send(message);
            store.finishShipment(office, shipment.id(), "ENVIADO", providerId, null, now);
        } catch (RuntimeException e) {
            LOG.warn("Falha ao enviar o aviso {} ({}): {}", shipment.id(), shipment.tipo(), e.getClass().getSimpleName());
            store.finishShipment(office, shipment.id(), "FALHOU", null, e.getClass().getSimpleName(), now);
        }
    }

    /** Monta o e-mail na hora de enviar, com o que vale agora. Nulo = nao ha o que dizer (nao se manda e-mail vazio). */
    private EmailMessage build(UUID office, ReminderStore.ShipmentRow shipment) {
        EscritorioId officeId = EscritorioId.of(office);
        OfficeUsers.UserContact user = shipment.usuarioId() == null ? null
                : officeUsers.find(officeId, shipment.usuarioId()).orElse(null);
        if (user == null) {
            return null;
        }
        String officeName = requests.officeName(office);
        switch (shipment.tipo()) {
            case "RESUMO_DIARIO": {
                int[] counts = requests.todayCounts(office, shipment.dia());
                // counts: vencem hoje, atrasadas (as paradas ficam de fora de proposito), completas para revisar, em aberto
                String link = urls.officeUrl().replaceAll("/$", "") + "/hoje";
                EmailMessage summary = texts.summary(user.email(), user.nome(), shipment.dia(), counts[1], counts[2], counts[0],
                        link);
                return summary == null ? null : summary.withSender(officeName + " (TeMandei)", null);
            }
            case "CLIENTE_COMPLETOU": {
                RequestStore.RequestRow request = requests.findRequest(office, shipment.solicitacaoId()).orElse(null);
                return request == null ? null
                        : texts.completed(user.email(), user.nome(), request.clienteNome(), request.titulo(), requestLink(request.id()))
                                .withSender(officeName + " (TeMandei)", null);
            }
            case "AVISO_RETENCAO": {
                RetentionStore.Due due = shipment.solicitacaoId() == null ? null : requestDue(office, shipment.solicitacaoId());
                return due == null ? null
                        : texts.retentionWarning(user.email(), user.nome(), due.clienteNome(), due.titulo(), due.apagarEm(),
                                retentionDays(office), requestLink(due.id())).withSender(officeName + " (TeMandei)", null);
            }
            case "AVISO_CANCELAMENTO": {
                RetentionStore.Cancellation cancellation = retentionStore.cancellation(office).orElse(null);
                if (cancellation == null) {
                    return null; // o escritorio foi reativado: o aviso perdeu o sentido
                }
                String settings = urls.officeUrl().replaceAll("/$", "") + "/configuracoes";
                boolean finalWarning = cancellation.exclusaoEm().isBefore(clock.instant().plus(java.time.Duration.ofDays(8)));
                return texts.cancellation(user.email(), user.nome(), officeName, cancellation.exclusaoEm(), settings, finalWarning)
                        .withSender(officeName + " (TeMandei)", null);
            }
            case "ONBOARDING": {
                Integer step = shipment.passo();
                boolean wanted = step != null
                        && officeUsers.forOnboarding(officeId).stream().anyMatch(u -> u.id().equals(user.id()));
                if (!wanted) {
                    return null; // o administrador desligou as dicas depois de a mensagem entrar na fila
                }
                OnboardingService.Checklist checklist = onboarding.checklist(office);
                java.util.OptionalInt trial = planGuard.trialDaysLeft(officeId);
                if ((step == 1 || step == 3) && checklist.complete()) {
                    return null; // nada a lembrar: o escritorio ja fez os tres passos
                }
                if ((step == 7 || step == 12) && trial.isEmpty()) {
                    return null; // ja assinou (ou o teste acabou): a mensagem sobre o teste perdeu o sentido
                }
                String base = urls.officeUrl().replaceAll("/$", "");
                boolean[] done = {checklist.steps().get(0).done(), checklist.steps().get(1).done(), checklist.steps().get(2).done()};
                return texts.onboarding(step, user.email(), user.nome(),
                        new NoticeTexts.Onboarding(officeName, done, checklist.nextStep(), checklist.clients(), checklist.requests(),
                                checklist.clientSends(), trial.isPresent() ? trial.getAsInt() : null, base + "/hoje",
                                base + "/assinatura", base + "/minha-conta")).withSender(officeName + " (TeMandei)", null);
            }
            case "ALERTA_CONTADOR": {
                RequestStore.RequestRow request = requests.findRequest(office, shipment.solicitacaoId()).orElse(null);
                return request == null ? null
                        : texts.silentClient(user.email(), user.nome(), request.clienteNome(), request.titulo(), request.prazo(),
                                requestLink(request.id())).withSender(officeName + " (TeMandei)", null);
            }
            default:
                return null;
        }
    }

    private RetentionStore.Due requestDue(UUID office, UUID requestId) {
        return requests.findRequest(office, requestId)
                .map(r -> new RetentionStore.Due(r.id(), r.titulo(), r.clienteNome(), requests.retentionDate(office, requestId), null))
                .orElse(null);
    }

    private int retentionDays(UUID office) {
        return requests.retentionDays(office);
    }

    private String requestLink(UUID requestId) {
        return urls.officeUrl().replaceAll("/$", "") + "/solicitacoes/" + requestId;
    }
}
