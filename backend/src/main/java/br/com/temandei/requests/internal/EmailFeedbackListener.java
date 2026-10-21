package br.com.temandei.requests.internal;

import br.com.temandei.clients.ClientDirectory;
import br.com.temandei.notifications.EmailFeedback;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.TenantContext;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * O que fazer quando o provedor avisa que um e-mail devolveu ou foi marcado como spam. Acha o escritorio e o contato pelo id
 * da mensagem (consulta do sistema) e age so dentro daquele escritorio:
 * <ul>
 *   <li>bounce permanente: o endereco e marcado como invalido e os lembretes seguintes sao pulados ate o escritorio corrigir;</li>
 *   <li>reclamacao (spam): o contato passa a "nao quer receber mensagens";</li>
 *   <li>bounce passageiro (caixa cheia, servidor fora do ar): ignorado, o provedor tenta de novo sozinho.</li>
 * </ul>
 * O aviso fica na trilha da solicitacao, para o contador entender por que os lembretes pararam.
 */
@Component
class EmailFeedbackListener {

    private static final Logger LOG = LoggerFactory.getLogger(EmailFeedbackListener.class);

    private final ReminderStore store;
    private final ClientDirectory clients;
    private final RequestSupport support;
    private final TransactionTemplate tx;

    EmailFeedbackListener(ReminderStore store, ClientDirectory clients, RequestSupport support,
                          PlatformTransactionManager txManager) {
        this.store = store;
        this.clients = clients;
        this.support = support;
        this.tx = new TransactionTemplate(txManager);
    }

    @EventListener
    void on(EmailFeedback feedback) {
        if (feedback.kind() == EmailFeedback.Kind.BOUNCE_TRANSIENT) {
            return;
        }
        ReminderStore.ShipmentOwner owner = store.shipmentOwner(feedback.providerMessageId()).orElse(null);
        if (owner == null) {
            LOG.info("Retorno de e-mail de uma mensagem desconhecida; ignorado");
            return;
        }
        EscritorioId office = EscritorioId.of(owner.escritorioId());
        TenantContext.runAs(office, () -> tx.executeWithoutResult(status -> {
            boolean permanent = feedback.kind() == EmailFeedback.Kind.BOUNCE_PERMANENT;
            String reason = (permanent ? "BOUNCE" : "RECLAMACAO") + (feedback.detail().isBlank() ? "" : ":" + feedback.detail());
            if (permanent) {
                feedback.addresses().forEach(address -> clients.markEmailInvalid(office, owner.contatoId(), address, reason));
            } else {
                clients.markRefusedMessages(office, owner.contatoId());
            }
            store.noteShipmentError(owner.escritorioId(), feedback.providerMessageId(), reason);
            store.requestOfShipment(owner.escritorioId(), feedback.providerMessageId()).ifPresent(requestId ->
                    support.event(owner.escritorioId(), requestId, permanent ? "EMAIL_DEVOLVIDO" : "RECLAMACAO_RECEBIDA",
                            "SISTEMA", null, java.util.Map.of("motivo", reason)));
        }));
    }
}
