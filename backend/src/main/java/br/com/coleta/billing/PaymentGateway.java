package br.com.coleta.billing;

import java.time.Instant;
import java.util.Map;

/**
 * Porta do gateway de pagamento. Fase A: FakeGateway (simula assinatura, falha, atraso, cancelamento,
 * webhooks repetidos e fora de ordem, fila pausada e eventos de nota fiscal). Fase B: Asaas.
 */
public interface PaymentGateway {

    SubscriptionRef createSubscription(NewSubscription request);

    void cancelSubscription(String subscriptionId);

    /** Consulta usada pelo job de reconciliacao, para recuperar eventos de webhook perdidos. */
    SubscriptionSnapshot fetchSubscription(String subscriptionId);

    /** Valida a assinatura/token do webhook e converte o corpo em um evento do dominio. */
    GatewayEvent parseWebhook(String rawBody, Map<String, String> headers);

    record NewSubscription(String customerName, String customerEmail, String customerDocument, String planCode,
                           int trialDays) {
    }

    record SubscriptionRef(String subscriptionId, String customerId) {
    }

    record SubscriptionSnapshot(String subscriptionId, SubscriptionState state, Instant nextDueDate) {
    }

    enum SubscriptionState {
        TRIAL,
        ACTIVE,
        PAST_DUE,
        CANCELED
    }

    /** {@code eventId} e a chave de idempotencia: o mesmo evento pode chegar mais de uma vez. */
    record GatewayEvent(String eventId, String type, String subscriptionId, Instant occurredAt) {
    }
}
