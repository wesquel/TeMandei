package br.com.temandei.requests.internal;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import br.com.temandei.identity.OfficeUsers;
import br.com.temandei.requests.internal.StateMachines.Actor;
import br.com.temandei.requests.internal.StateMachines.ItemState;
import br.com.temandei.requests.internal.StateMachines.ItemStatus;
import br.com.temandei.requests.internal.StateMachines.RequestStatus;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import org.springframework.stereotype.Component;

/**
 * Regras de estado compartilhadas pelo painel do escritorio e pela pagina do cliente final: quando um item esta
 * enviado, quando a solicitacao esta completa, a trilha de eventos e a montagem das telas. Os status so mudam pelas
 * maquinas de estado ({@link StateMachines}).
 */
@Component
class RequestSupport {

    private static final TypeReference<Map<String, Object>> DETAILS = new TypeReference<>() { };
    private static final TypeReference<List<String>> OPTIONS = new TypeReference<>() { };

    private final RequestStore store;
    private final RetentionStore retention;
    private final ReminderStore reminders;
    private final OfficeUsers officeUsers;
    private final JsonMapper json;
    private final Clock clock;

    RequestSupport(RequestStore store, RetentionStore retention, ReminderStore reminders, OfficeUsers officeUsers,
                   JsonMapper json, Clock clock) {
        this.store = store;
        this.retention = retention;
        this.reminders = reminders;
        this.officeUsers = officeUsers;
        this.json = json;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ estado

    /** Muda o status de um item, se a maquina de estados permitir para este ator. */
    void transitionItem(UUID office, RequestStore.ItemRow item, ItemStatus to, Actor actor) {
        ItemStatus from = ItemStatus.valueOf(item.status());
        StateMachines.requireItemMove(from, to, actor);
        if (from != to) {
            store.setItemStatus(office, item.id(), to.name());
        }
    }

    /**
     * Reavalia o status de um item depois de uma resposta ou de um arquivo. Itens aceitos ou marcados como "nao se
     * aplica" so mudam por acao propria (aceite, resposta nova), nunca por esta reavaliacao; em correcao, so saem dela
     * quando o cliente de fato responde de novo.
     */
    void reevaluateItem(UUID office, RequestStore.ItemRow item) {
        ItemStatus current = ItemStatus.valueOf(item.status());
        if (current == ItemStatus.ACEITO || current == ItemStatus.NAO_SE_APLICA) {
            return;
        }
        int files = store.countFiles(office, item.id(), "CONCLUIDO");
        boolean provided = switch (item.tipo()) {
            case "ARQUIVO" -> files > 0;
            case "TEXTO" -> item.respostaTexto() != null && !item.respostaTexto().isBlank();
            case "VALOR" -> item.respostaValor() != null;
            case "DATA" -> item.respostaData() != null;
            case "SIM_NAO" -> item.respostaSimNao() != null
                    && !(item.pedeArquivoSeSim() && Boolean.TRUE.equals(item.respostaSimNao()) && files == 0);
            default -> false;
        };
        ItemStatus next = provided ? ItemStatus.ENVIADO
                : (current == ItemStatus.CORRECAO_PEDIDA ? ItemStatus.CORRECAO_PEDIDA : ItemStatus.PENDENTE);
        transitionItem(office, item, next, Actor.CLIENTE);
    }

    /** Recalcula o status da solicitacao a partir dos itens e registra o evento quando ela fica completa. */
    void recompute(UUID office, UUID requestId, String actor, String ip) {
        RequestStore.RequestRow request = store.findRequest(office, requestId).orElseThrow();
        if (StateMachines.closed(RequestStatus.valueOf(request.status()))) {
            return;
        }
        RequestStatus next = StateMachines.derive(itemStates(office, requestId));
        if (!next.name().equals(request.status())) {
            store.updateStatus(office, requestId, next.name(), next == RequestStatus.COMPLETA ? clock.instant() : null);
            if (next == RequestStatus.COMPLETA) {
                event(office, requestId, "SOLICITACAO_COMPLETA", actor, ip, Map.of());
                onCompleted(office, request);
            }
        }
    }

    /**
     * O cliente terminou: os lembretes que faltam deixam de valer e os usuarios que pediram recebem o aviso. O aviso entra na
     * fila na mesma transacao do status (o job envia em seguida), entao nao se perde nem sai antes de o status estar salvo.
     */
    private void onCompleted(UUID office, RequestStore.RequestRow request) {
        reminders.cancelPending(office, request.id(), "COMPLETA");
        LocalDate day = today(office);
        for (OfficeUsers.UserContact user : officeUsers.forCompletionNotice(br.com.temandei.shared.tenant.EscritorioId.of(office))) {
            reminders.insertShipment(office, request.id(), null, "CLIENTE_COMPLETOU", null, user.id(), user.email(), day,
                    "PENDENTE");
        }
    }

    List<ItemState> itemStates(UUID office, UUID requestId) {
        return store.items(office, requestId).stream()
                .map(i -> new ItemState(ItemStatus.valueOf(i.status()), i.obrigatorio())).toList();
    }

    LocalDate today(UUID office) {
        return LocalDate.now(clock.withZone(store.officeZone(office)));
    }

    static Progress progress(List<RequestStore.ItemRow> items) {
        int requiredTotal = (int) items.stream().filter(RequestStore.ItemRow::obrigatorio).count();
        int requiredDone = (int) items.stream().filter(RequestStore.ItemRow::obrigatorio)
                .filter(i -> done(i.status())).count();
        int done = (int) items.stream().filter(i -> done(i.status())).count();
        return new Progress(requiredDone, requiredTotal, done, items.size());
    }

    private static boolean done(String status) {
        return StateMachines.DONE.contains(ItemStatus.valueOf(status));
    }

    // ------------------------------------------------------------------ eventos

    void event(UUID office, UUID requestId, String type, String actor, String ip, Map<String, Object> details) {
        store.insertEvent(office, requestId, type, actor, ip, json.writeValueAsString(details));
    }

    // -------------------------------------------------------------------- telas

    RequestView officeView(UUID office, UUID requestId) {
        RequestStore.RequestRow request = store.findRequest(office, requestId).orElseThrow();
        List<RequestStore.ItemRow> items = store.allItems(office, requestId);
        List<RequestStore.FileRow> rows = store.files(office, requestId);
        Map<UUID, String> itemTitleByFile = new HashMap<>();
        Map<UUID, String> titleByItem = items.stream().collect(Collectors.toMap(RequestStore.ItemRow::id,
                RequestStore.ItemRow::titulo));
        rows.forEach(f -> itemTitleByFile.put(f.id(), titleByItem.get(f.itemId())));
        Map<UUID, List<FileView>> files = rows.stream().collect(Collectors.groupingBy(
                RequestStore.FileRow::itemId, LinkedHashMap::new, Collectors.mapping(
                        f -> new FileView(f.id(), f.nome(), f.tipo(), f.tamanho(), f.status(), f.concluidoEm(),
                                f.duplicadoDe() == null ? null : itemTitleByFile.get(f.duplicadoDe())),
                        Collectors.toList())));
        List<RequestStore.EventRow> eventRows = store.events(office, requestId);
        java.util.Set<UUID> userIds = items.stream().map(RequestStore.ItemRow::decididoPor)
                .filter(java.util.Objects::nonNull).collect(Collectors.toCollection(java.util.HashSet::new));
        eventRows.forEach(e -> userId(e.ator()).ifPresent(userIds::add));
        Map<UUID, String> deciders = store.userNames(office, userIds);
        List<ItemView> itemViews = items.stream().map(i -> new ItemView(i.id(), i.ordem(), i.titulo(), i.instrucao(),
                i.porQue(), i.exemplo(), options(i), i.tipo(), i.obrigatorio(), i.solicitado(), i.sensivel(), i.pedeArquivoSeSim(), i.status(), i.respostaTexto(),
                i.respostaValor(), i.respostaData(), i.respostaSimNao(), i.motivoNaoSeAplica(), i.motivoCorrecao(),
                decided(i) ? deciders.get(i.decididoPor()) : null, decided(i) ? i.decididoEm() : null,
                files.getOrDefault(i.id(), List.of()))).toList();
        List<EventView> events = eventRows.stream()
                .map(e -> new EventView(e.tipo(), e.ator(), e.criadoEm(), userId(e.ator()).map(deciders::get).orElse(null),
                        json.readValue(e.detalhesJson(), DETAILS)))
                .toList();
        Instant now = clock.instant();
        RequestStore.LinkRow link = store.activeLink(office, requestId, now).orElse(null);
        LocalDate today = today(office);
        boolean late = StateMachines.late(RequestStatus.valueOf(request.status()), request.prazo(), today);
        boolean stalled = StateMachines.stalled(RequestStatus.valueOf(request.status()), request.prazo(), today,
                store.stalledDays(office));
        RetentionStore.Lifecycle lifecycle = retention.lifecycle(office, requestId);
        return new RequestView(request.id(), request.titulo(), request.prazo(), request.status(), late, stalled,
                request.clienteId(), request.clienteNome(), request.contatoId(), request.contatoNome(),
                request.criadoEm(), request.completaEm(), request.encerradaEm(), request.encerradaMotivo(), link != null,
                link == null ? null : link.expiraEm(),
                progress(items.stream().filter(RequestStore.ItemRow::solicitado).toList()), itemViews, events,
                reminders.isPaused(office, requestId),
                reminders.remindersOf(office, requestId).stream()
                        .map(r -> new ReminderView(r.ordem(), r.referencia(), r.dias(), r.programadoPara(), r.status(),
                                r.motivo()))
                        .toList(),
                lifecycle.arquivosApagadosEm() == null ? lifecycle.apagarEm() : null, lifecycle.arquivosApagadosEm());
    }

    /** O ator de um evento do escritorio e "USUARIO:<id>". */
    private static java.util.Optional<UUID> userId(String actor) {
        if (actor == null || !actor.startsWith("USUARIO:")) {
            return java.util.Optional.empty();
        }
        try {
            return java.util.Optional.of(UUID.fromString(actor.substring("USUARIO:".length())));
        } catch (IllegalArgumentException e) {
            return java.util.Optional.empty();
        }
    }

    /** So vale mostrar quem decidiu enquanto a decisao esta de pe: item aceito ou com correcao pedida. */
    private static boolean decided(RequestStore.ItemRow item) {
        return item.decididoEm() != null
                && (item.status().equals(ItemStatus.ACEITO.name()) || item.status().equals(ItemStatus.CORRECAO_PEDIDA.name()));
    }

    private List<String> options(RequestStore.ItemRow item) {
        return json.readValue(item.opcoesJson(), OPTIONS);
    }

    PublicRequestView publicView(UUID office, UUID requestId, long maxFileBytes) {
        RequestStore.RequestRow request = store.findRequest(office, requestId).orElseThrow();
        List<RequestStore.ItemRow> items = store.items(office, requestId);
        Map<UUID, List<PublicFileView>> files = store.files(office, requestId).stream().collect(Collectors.groupingBy(
                RequestStore.FileRow::itemId, LinkedHashMap::new, Collectors.mapping(
                        f -> new PublicFileView(f.id(), f.nome(), f.tamanho()), Collectors.toList())));
        List<PublicItemView> itemViews = items.stream().map(i -> new PublicItemView(i.id(), i.ordem(), i.titulo(),
                i.instrucao(), i.porQue(), i.exemplo(), options(i), i.tipo(), i.obrigatorio(), i.sensivel(), i.pedeArquivoSeSim(), i.status(),
                i.respostaTexto(), i.respostaValor(), i.respostaData(), i.respostaSimNao(), i.motivoNaoSeAplica(),
                i.motivoCorrecao(), files.getOrDefault(i.id(), List.of()))).toList();
        RetentionStore.Lifecycle lifecycle = retention.lifecycle(office, requestId);
        return new PublicRequestView(store.officeName(office), store.logoKey(office) != null, request.titulo(), request.prazo(),
                request.status(), request.clienteNome(), request.contatoNome(), progress(items), itemViews,
                new UploadLimits(maxFileBytes, UploadRules.extensions(), UploadRules.MAX_FILES_PER_ITEM),
                store.retentionDays(office), lifecycle.arquivosApagadosEm() == null ? lifecycle.apagarEm() : null,
                lifecycle.arquivosApagadosEm() != null);
    }
}
