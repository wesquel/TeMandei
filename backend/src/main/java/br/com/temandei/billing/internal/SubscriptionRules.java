package br.com.temandei.billing.internal;

import java.time.Instant;
import java.util.Map;

import br.com.temandei.billing.PaymentGateway.EventTypes;
import br.com.temandei.billing.PaymentGateway.SubscriptionState;

/**
 * Regras de estado da assinatura, sem banco: dado o estado atual e um evento do gateway, diz o que fazer. O gateway entrega "pelo
 * menos uma vez" e sem ordem garantida (um {@code PAYMENT_OVERDUE} pode chegar depois do {@code PAYMENT_CONFIRMED} que o desfez),
 * entao o que vale e o INSTANTE em que o evento ocorreu, nao a ordem de chegada:
 * <ul>
 *   <li>evento mais antigo que o que definiu o estado atual e ignorado (fora de ordem);</li>
 *   <li>empate de instante: pagamento confirmado vence atraso;</li>
 *   <li>cancelada e definitivo: nada reabre a assinatura;</li>
 *   <li>cancelamento pelo gateway vale mesmo chegando atrasado (nao ha como "desfazer" um cancelamento).</li>
 * </ul>
 * Com isso, qualquer ordem de chegada dos mesmos eventos termina no mesmo estado (propriedade testada).
 */
final class SubscriptionRules {

    static final String TRIAL = "TRIAL";
    static final String ACTIVE = "ATIVA";
    static final String LATE = "ATRASADA";
    static final String CANCELED = "CANCELADA";
    /** Evento local (nao vem do gateway): o teste gratis acabou e ninguem assinou. */
    static final String TRIAL_EXPIRED = "TRIAL_EXPIRADO";

    /** Eventos em que o dinheiro voltou (estorno total, chargeback, recebimento desfeito): a conta e suspensa, como no atraso. */
    static final java.util.Set<String> REVERSALS = java.util.Set.of(
            EventTypes.PAYMENT_REFUNDED, EventTypes.PAYMENT_CHARGEBACK_REQUESTED, EventTypes.PAYMENT_RECEIVED_IN_CASH_UNDONE);

    private static final Map<String, Integer> TIE_RANK = Map.of(
            EventTypes.PAYMENT_OVERDUE, 1, TRIAL_EXPIRED, 1,
            EventTypes.PAYMENT_REFUNDED, 1, EventTypes.PAYMENT_CHARGEBACK_REQUESTED, 1, EventTypes.PAYMENT_RECEIVED_IN_CASH_UNDONE, 1,
            EventTypes.PAYMENT_CONFIRMED, 2, EventTypes.PAYMENT_RECEIVED, 2);

    private SubscriptionRules() {
    }

    /** Resultado: o novo estado (nulo = nao muda) e o que registrar no historico. */
    record Decision(String newStatus, String result, boolean advances) {

        Decision(String newStatus, String result) {
            this(newStatus, result, false);
        }

        boolean changes() {
            return newStatus != null;
        }

        /** Grava o instante/tipo do evento mesmo sem mudar o estado (o evento mais novo tem que vencer os mais velhos que chegarem depois). */
        boolean updatesClock() {
            return newStatus != null || advances;
        }
    }

    /**
     * @param status      estado atual (TRIAL, ATIVA, ATRASADA, CANCELADA)
     * @param stateAt     instante do evento que definiu o estado atual
     * @param stateEvent  tipo desse evento (para desempatar); pode ser nulo
     */
    static Decision decide(String status, Instant stateAt, String stateEvent, String type, Instant occurredAt) {
        switch (type) {
            case EventTypes.INVOICE_AUTHORIZED:
                return new Decision(null, "NOTA_EMITIDA");
            case EventTypes.INVOICE_ERROR:
                return new Decision(null, "ERRO_NOTA");
            case EventTypes.SUBSCRIPTION_DELETED:
                return CANCELED.equals(status) ? new Decision(null, "JA_CANCELADA") : new Decision(CANCELED, CANCELED);
            case EventTypes.PAYMENT_CONFIRMED:
            case EventTypes.PAYMENT_RECEIVED:
                return move(status, stateAt, stateEvent, type, occurredAt, ACTIVE);
            case EventTypes.PAYMENT_OVERDUE:
            case EventTypes.PAYMENT_REFUNDED:
            case EventTypes.PAYMENT_CHARGEBACK_REQUESTED:
            case EventTypes.PAYMENT_RECEIVED_IN_CASH_UNDONE:
                return move(status, stateAt, stateEvent, type, occurredAt, LATE);
            case EventTypes.PAYMENT_PARTIALLY_REFUNDED:
                // parte do valor voltou, a cobranca continua paga: fica no historico e o acesso nao muda
                return new Decision(null, "ESTORNO_PARCIAL");
            case TRIAL_EXPIRED:
                // so vale para quem ainda esta no teste: quem pagou antes do fim (ativa) ou ja esta atrasada nao muda
                return TRIAL.equals(status) ? move(status, stateAt, stateEvent, type, occurredAt, LATE) : new Decision(null, "IGNORADO_FORA_DO_TESTE");
            default:
                return new Decision(null, "IGNORADO_TIPO_DESCONHECIDO");
        }
    }

    private static Decision move(String status, Instant stateAt, String stateEvent, String type, Instant occurredAt, String target) {
        if (CANCELED.equals(status)) {
            return new Decision(null, "IGNORADO_CANCELADA");
        }
        if (stateAt != null) {
            int order = occurredAt.compareTo(stateAt);
            if (order < 0) {
                return new Decision(null, "IGNORADO_FORA_DE_ORDEM");
            }
            if (order == 0 && stateEvent != null
                    && TIE_RANK.getOrDefault(type, 0) <= TIE_RANK.getOrDefault(stateEvent, 0)) {
                return new Decision(null, "IGNORADO_FORA_DE_ORDEM");
            }
        }
        return target.equals(status) ? new Decision(null, "JA_" + target, true) : new Decision(target, target);
    }

    /** Estado do dominio a partir do que o gateway informa na consulta (reconciliacao). */
    static String fromGateway(SubscriptionState state) {
        return switch (state) {
            case TRIAL -> TRIAL;
            case ACTIVE -> ACTIVE;
            case PAST_DUE -> LATE;
            case CANCELED -> CANCELED;
        };
    }

    /** Pode criar coisas novas? Trial e ativa podem; atrasada e cancelada so leem e exportam. */
    static boolean writable(String status) {
        return TRIAL.equals(status) || ACTIVE.equals(status);
    }
}
