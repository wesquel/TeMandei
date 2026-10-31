package br.com.temandei.billing;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.Optional;

/**
 * Porta do gateway de pagamento. O adaptador e o Asaas ({@code AsaasGateway}); o resto do modulo so conhece esta interface e os
 * nomes de evento abaixo (os mesmos do Asaas).
 * <p>
 * Os metodos que falam com o gateway lancam {@link GatewayException}: {@code UNAVAILABLE} quando vale tentar de novo (rede, 5xx,
 * limite de requisicoes), {@code REJECTED} quando o gateway recusou os dados (com um texto para mostrar ao usuario) e
 * {@code NOT_CONFIGURED} quando nao ha chave de API neste ambiente.
 */
public interface PaymentGateway {

    /** Ha chave de API neste ambiente? Sem ela o escritorio usa o teste gratis, mas nao consegue assinar. */
    boolean configured();

    /** Devolve o id do cliente no gateway, reaproveitando o que ja existe para este {@code externalReference}. */
    String findOrCreateCustomer(NewCustomer customer);

    /** Cria a assinatura mensal e devolve o id dela no gateway. */
    String createSubscription(NewSubscription request);

    /** Troca o valor da assinatura (vale a partir da proxima cobranca). */
    void changePlan(String subscriptionId, int valueCents, String description);

    /** Remove a assinatura; o gateway avisa por webhook. Se ela ja nao existe, nao e erro. */
    void cancelSubscription(String subscriptionId);

    /** Consulta usada pelo job de reconciliacao e pelo "atualizar" da tela, para recuperar eventos de webhook perdidos. */
    SubscriptionSnapshot fetchSubscription(String subscriptionId);

    /** Endereco da fatura em aberto (atrasada primeiro) para o cliente pagar por Pix, boleto ou cartao; vazio se nao ha nenhuma. */
    Optional<String> openInvoiceUrl(String subscriptionId);

    /**
     * Valida o token do webhook e converte o corpo em um evento do dominio. Tolera campos que nao conhece.
     *
     * @throws InvalidWebhookException token invalido ou corpo que nao da para ler
     */
    GatewayEvent parseWebhook(String rawBody, Map<String, String> headers);

    record NewCustomer(String name, String email, String document, String externalReference) {
    }

    record NewSubscription(String customerId, String description, int valueCents, LocalDate firstDueDate, String externalReference) {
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
        /** O dinheiro VOLTOU: estorno total, chargeback pedido pelo banco do pagador e recebimento em dinheiro desfeito suspendem a conta. */
        String PAYMENT_REFUNDED = "PAYMENT_REFUNDED";
        String PAYMENT_CHARGEBACK_REQUESTED = "PAYMENT_CHARGEBACK_REQUESTED";
        String PAYMENT_RECEIVED_IN_CASH_UNDONE = "PAYMENT_RECEIVED_IN_CASH_UNDONE";
        /** Estorno de parte do valor: so fica registrado, o acesso nao muda. */
        String PAYMENT_PARTIALLY_REFUNDED = "PAYMENT_PARTIALLY_REFUNDED";
        String SUBSCRIPTION_DELETED = "SUBSCRIPTION_DELETED";
        String INVOICE_AUTHORIZED = "INVOICE_AUTHORIZED";
        String INVOICE_ERROR = "INVOICE_ERROR";
    }
}
