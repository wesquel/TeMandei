package br.com.temandei.requests.internal;

import java.time.LocalDate;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import br.com.temandei.shared.web.ApiException;

/**
 * Maquinas de estado do item e da solicitacao. Toda mudanca de status passa por aqui: o que nao esta na tabela e
 * recusado, em vez de cada tela decidir por conta propria.
 * <p>
 * Item: Pendente -> Enviado -> Aceito | Correcao pedida | Nao se aplica. Solicitacao: Aberta -> Parcial -> Completa ->
 * Concluida. "Atrasada" nao e estado: e derivada do prazo.
 */
final class StateMachines {

    private StateMachines() {
    }

    enum ItemStatus { PENDENTE, ENVIADO, ACEITO, CORRECAO_PEDIDA, NAO_SE_APLICA }

    /** Encerrada: o escritorio desistiu de cobrar sem concluir. Nunca e calculada; so o escritorio encerra e reabre. */
    enum RequestStatus { ABERTA, PARCIAL, COMPLETA, CONCLUIDA, ENCERRADA }

    enum Actor { CLIENTE, ESCRITORIO }

    private static final Map<Actor, Map<ItemStatus, Set<ItemStatus>>> ITEM = Map.of(
            Actor.CLIENTE, Map.of(
                    ItemStatus.PENDENTE, EnumSet.of(ItemStatus.ENVIADO, ItemStatus.NAO_SE_APLICA),
                    ItemStatus.ENVIADO, EnumSet.of(ItemStatus.PENDENTE, ItemStatus.NAO_SE_APLICA),
                    ItemStatus.CORRECAO_PEDIDA, EnumSet.of(ItemStatus.ENVIADO, ItemStatus.NAO_SE_APLICA),
                    ItemStatus.NAO_SE_APLICA, EnumSet.of(ItemStatus.PENDENTE, ItemStatus.ENVIADO)),
            Actor.ESCRITORIO, Map.of(
                    ItemStatus.ENVIADO, EnumSet.of(ItemStatus.ACEITO, ItemStatus.CORRECAO_PEDIDA),
                    ItemStatus.NAO_SE_APLICA, EnumSet.of(ItemStatus.ACEITO, ItemStatus.CORRECAO_PEDIDA),
                    ItemStatus.CORRECAO_PEDIDA, EnumSet.of(ItemStatus.ACEITO),
                    ItemStatus.ACEITO, EnumSet.of(ItemStatus.ENVIADO, ItemStatus.CORRECAO_PEDIDA)));

    /** Ficar no mesmo status e sempre permitido (nada muda). */
    static boolean allowed(ItemStatus from, ItemStatus to, Actor actor) {
        return from == to || ITEM.getOrDefault(actor, Map.of()).getOrDefault(from, Set.of()).contains(to);
    }

    static void requireItemMove(ItemStatus from, ItemStatus to, Actor actor) {
        if (!allowed(from, to, actor)) {
            throw ApiException.conflict("TRANSICAO_INVALIDA", message(from, to, actor));
        }
    }

    private static String message(ItemStatus from, ItemStatus to, Actor actor) {
        if (from == ItemStatus.ACEITO && actor == Actor.CLIENTE) {
            return "O escritório já aceitou este item.";
        }
        return "Este item não pode passar de " + from + " para " + to + ".";
    }

    // ------------------------------------------------------------------------------ solicitacao

    /** Itens que contam como "feito" para a solicitacao ficar completa. */
    static final Set<ItemStatus> DONE = EnumSet.of(ItemStatus.ENVIADO, ItemStatus.ACEITO, ItemStatus.NAO_SE_APLICA);

    record ItemState(ItemStatus status, boolean required) {
    }

    /**
     * Status que a solicitacao deve ter, dado o estado dos itens. Completa exige os obrigatorios prontos e nenhuma correcao
     * pendente (de obrigatorio ou de opcional). Concluida nunca e calculada: so o escritorio conclui.
     */
    static RequestStatus derive(List<ItemState> items) {
        boolean anyProgress = items.stream().anyMatch(i -> i.status() != ItemStatus.PENDENTE);
        boolean noRequired = items.stream().noneMatch(ItemState::required);
        boolean requiredDone = items.stream().filter(ItemState::required).allMatch(i -> DONE.contains(i.status()));
        // Correcao pedida em QUALQUER item (ate opcional) mantem o pedido em andamento: o cliente nao pode achar que acabou.
        boolean pendingCorrection = items.stream().anyMatch(i -> i.status() == ItemStatus.CORRECAO_PEDIDA);
        if (requiredDone && !pendingCorrection && (!noRequired || anyProgress)) {
            return RequestStatus.COMPLETA;
        }
        return anyProgress ? RequestStatus.PARCIAL : RequestStatus.ABERTA;
    }

    /** O escritorio so conclui quando esta completa e todo item obrigatorio foi aceito (ou nao se aplica). */
    static boolean canConclude(RequestStatus status, List<ItemState> items) {
        return status == RequestStatus.COMPLETA && items.stream().filter(ItemState::required)
                .allMatch(i -> i.status() == ItemStatus.ACEITO || i.status() == ItemStatus.NAO_SE_APLICA);
    }

    /** Atrasada: ainda em andamento (aberta ou parcial) e com o prazo antes de hoje. */
    static boolean late(RequestStatus status, LocalDate deadline, LocalDate today) {
        return (status == RequestStatus.ABERTA || status == RequestStatus.PARCIAL) && deadline.isBefore(today);
    }

    /**
     * Parada: atrasada ha {@code stalledDays} dias ou mais. Continua atrasada (o prazo passou), so deixa de ser tratada como
     * urgencia: sai do topo do painel e do resumo diario e vai para o grupo "Paradas".
     */
    static boolean stalled(RequestStatus status, LocalDate deadline, LocalDate today, int stalledDays) {
        return late(status, deadline, today) && !deadline.isAfter(today.minusDays(stalledDays));
    }

    /** Fim de linha para clientes e lembretes: concluida ou encerrada nao recebe mais envio nem lembrete. */
    static boolean closed(RequestStatus status) {
        return status == RequestStatus.CONCLUIDA || status == RequestStatus.ENCERRADA;
    }}
