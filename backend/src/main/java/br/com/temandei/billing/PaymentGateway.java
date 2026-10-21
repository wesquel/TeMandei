package br.com.temandei.billing;

import java.time.Instant;
import java.util.Map;

/**
 * Porta do gateway de pagamento. Fase A: FakeGateway (simula assinatura, trial, falha, atraso, cancelamento, webhooks
 * repetidos e fora de ordem, fila pausada e eventos de nota fiscal). Fase B: Asaas, mapeando os mesmos eventos.
 */
public interface PaymentGateway {

    SubscriptionRef createSubscription(NewSubscription request);

    /** Troca o plano da assinatura (vale a partir da proxima cobranca). */
    void changePlan(String subscriptionId, String planCode);

    void cancelSubscription(String subscriptionId);

    /** Consulta usada pelo job de reconciliacao, para recuperar eventos de webhook perdidos. */
    SubscriptionSnapshot fetchSubscription(String subscriptionId);

    /**
     * Valida a assinatura/token do webhook e converte o corpo em um evento do dominio. Tolera campos que nao conhece.
     *
     * @throws InvalidWebhookException assinatura invalida ou corpo que nao da para ler
     */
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

    /** Tipos de evento que o dominio entende (nomes do Asaas); qualquer outro e gravado e ignorado. */
    interface EventTypes {
        String PAYMENT_CONFIRMED = "PAYMENT_CONFIRMED";
        String PAYMENT_RECEIVED = "PAYMENT_RECEIVED";
        String PAYMENT_OVERDUE = "PAYMENT_OVERDUE";
        String PAYMENT_REFUSED = "PAYMENT_REFUSED";
        String SUBSCRIPTION_DELETED = "SUBSCRIPTION_DELETED";
        String INVOICE_AUTHORIZED = "INVOICE_AUTHORIZED";
        String INVOICE_ERROR = "INVOICE_ERROR";
    }
}
