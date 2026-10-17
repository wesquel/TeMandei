package br.com.coleta.requests.internal;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import org.springframework.stereotype.Component;

/**
 * Regras de estado compartilhadas pelo painel do escritorio e pela pagina do cliente final: quando um item esta
 * enviado, quando a solicitacao esta completa, a trilha de eventos e a montagem das telas.
 */
@Component
class RequestSupport {

    static final Set<String> DONE_ITEM_STATUSES = Set.of("ENVIADO", "ACEITO", "NAO_SE_APLICA");
    private static final TypeReference<Map<String, Object>> DETAILS = new TypeReference<>() { };

    private final RequestStore store;
    private final JsonMapper json;
    private final Clock clock;

    RequestSupport(RequestStore store, JsonMapper json, Clock clock) {
        this.store = store;
        this.json = json;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ estado

    /**
     * Reavalia o status de um item depois de uma resposta ou de um arquivo. Itens aceitos, marcados como "nao se
     * aplica" ou em correcao so mudam por acao propria (aceite, resposta nova), nunca por esta reavaliacao.
     */
    void reevaluateItem(UUID office, RequestStore.ItemRow item) {
        if (item.status().equals("ACEITO") || item.status().equals("NAO_SE_APLICA")) {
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
        String next = provided ? "ENVIADO"
                : (item.status().equals("CORRECAO_PEDIDA") ? "CORRECAO_PEDIDA" : "PENDENTE");
        if (!next.equals(item.status())) {
            store.setItemStatus(office, item.id(), next);
        }
    }

    /** Recalcula o status da solicitacao a partir dos itens e registra o evento quando ela fica completa. */
    void recompute(UUID office, UUID requestId, String actor, String ip) {
        RequestStore.RequestRow request = store.findRequest(office, requestId).orElseThrow();
        if (request.status().equals("CONCLUIDA")) {
            return;
        }
        List<RequestStore.ItemRow> items = store.items(office, requestId);
        boolean anyProgress = items.stream().anyMatch(i -> !i.status().equals("PENDENTE"));
        boolean noRequired = items.stream().noneMatch(RequestStore.ItemRow::obrigatorio);
        boolean requiredDone = items.stream().filter(RequestStore.ItemRow::obrigatorio)
                .allMatch(i -> DONE_ITEM_STATUSES.contains(i.status()));
        String next = requiredDone && (!noRequired || anyProgress) ? "COMPLETA" : anyProgress ? "PARCIAL" : "ABERTA";
        if (!next.equals(request.status())) {
            store.updateStatus(office, requestId, next, next.equals("COMPLETA") ? clock.instant() : null);
            if (next.equals("COMPLETA")) {
                event(office, requestId, "SOLICITACAO_COMPLETA", actor, ip, Map.of());
            }
        }
    }

    static Progress progress(List<RequestStore.ItemRow> items) {
        int requiredTotal = (int) items.stream().filter(RequestStore.ItemRow::obrigatorio).count();
        int requiredDone = (int) items.stream().filter(RequestStore.ItemRow::obrigatorio)
                .filter(i -> DONE_ITEM_STATUSES.contains(i.status())).count();
        int done = (int) items.stream().filter(i -> DONE_ITEM_STATUSES.contains(i.status())).count();
        return new Progress(requiredDone, requiredTotal, done, items.size());
    }

    // ------------------------------------------------------------------ eventos

    void event(UUID office, UUID requestId, String type, String actor, String ip, Map<String, Object> details) {
        store.insertEvent(office, requestId, type, actor, ip, json.writeValueAsString(details));
    }

    // -------------------------------------------------------------------- telas

    RequestView officeView(UUID office, UUID requestId) {
        RequestStore.RequestRow request = store.findRequest(office, requestId).orElseThrow();
        List<RequestStore.ItemRow> items = store.items(office, requestId);
        Map<UUID, List<FileView>> files = store.files(office, requestId).stream().collect(Collectors.groupingBy(
                RequestStore.FileRow::itemId, LinkedHashMap::new, Collectors.mapping(
                        f -> new FileView(f.id(), f.nome(), f.tipo(), f.tamanho(), f.status(), f.concluidoEm()),
                        Collectors.toList())));
        List<ItemView> itemViews = items.stream().map(i -> new ItemView(i.id(), i.ordem(), i.titulo(), i.instrucao(),
                i.tipo(), i.obrigatorio(), i.sensivel(), i.pedeArquivoSeSim(), i.status(), i.respostaTexto(),
                i.respostaValor(), i.respostaData(), i.respostaSimNao(), i.motivoNaoSeAplica(), i.motivoCorrecao(),
                files.getOrDefault(i.id(), List.of()))).toList();
        List<EventView> events = store.events(office, requestId).stream()
                .map(e -> new EventView(e.tipo(), e.ator(), e.criadoEm(), json.readValue(e.detalhesJson(), DETAILS)))
                .toList();
        Instant now = clock.instant();
        RequestStore.LinkRow link = store.activeLink(office, requestId, now).orElse(null);
        return new RequestView(request.id(), request.titulo(), request.prazo(), request.status(), request.clienteId(),
                request.clienteNome(), request.contatoId(), request.contatoNome(), request.criadoEm(),
                request.completaEm(), link != null, link == null ? null : link.expiraEm(), progress(items), itemViews,
                events);
    }

    PublicRequestView publicView(UUID office, UUID requestId, long maxFileBytes) {
        RequestStore.RequestRow request = store.findRequest(office, requestId).orElseThrow();
        List<RequestStore.ItemRow> items = store.items(office, requestId);
        Map<UUID, List<PublicFileView>> files = store.files(office, requestId).stream().collect(Collectors.groupingBy(
                RequestStore.FileRow::itemId, LinkedHashMap::new, Collectors.mapping(
                        f -> new PublicFileView(f.id(), f.nome(), f.tamanho()), Collectors.toList())));
        List<PublicItemView> itemViews = items.stream().map(i -> new PublicItemView(i.id(), i.ordem(), i.titulo(),
                i.instrucao(), i.tipo(), i.obrigatorio(), i.sensivel(), i.pedeArquivoSeSim(), i.status(),
                i.respostaTexto(), i.respostaValor(), i.respostaData(), i.respostaSimNao(), i.motivoNaoSeAplica(),
                i.motivoCorrecao(), files.getOrDefault(i.id(), List.of()))).toList();
        return new PublicRequestView(store.officeName(office), request.titulo(), request.prazo(), request.status(),
                request.clienteNome(), request.contatoNome(), progress(items), itemViews,
                new UploadLimits(maxFileBytes, UploadRules.extensions(), UploadRules.MAX_FILES_PER_ITEM));
    }
}
