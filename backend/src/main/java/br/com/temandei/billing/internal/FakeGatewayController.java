package br.com.temandei.billing.internal;

import java.util.List;
import java.util.Set;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.shared.web.ApiException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Tela de simulacao do gateway (so administradores, so com {@code temandei.billing.fake.enabled=true}, nunca em producao): gera os
 * eventos da assinatura do proprio escritorio, entrega os webhooks assinados no endpoint real da aplicacao e deixa ligar os
 * defeitos do gateway real (evento repetido, fora de ordem, falha de entrega e fila pausada).
 */
@RestController
@RequestMapping("/api/simulacao/gateway")
@ConditionalOnProperty(name = "temandei.billing.fake.enabled", havingValue = "true")
class FakeGatewayController {

    record EventInput(@NotBlank(message = "Escolha o evento.") String tipo) {
    }

    record BehaviorInput(boolean duplicarProximo, boolean embaralhar, int falharProximos) {
    }

    record State(String assinaturaGateway, String estadoNoGateway, String estadoNaAplicacao, FakeGatewayControl.Config comportamento,
                 long fila, List<FakeGatewayControl.Pending> eventos, String webhookUrl) {
    }

    private static final Set<String> TYPES = Set.of("PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE", "PAYMENT_REFUSED",
            "SUBSCRIPTION_DELETED", "INVOICE_AUTHORIZED", "INVOICE_ERROR");

    private final FakeGatewayControl control;
    private final GatewayStore store;
    private final GatewayProcessor processor;
    private final String webhookUrl;

    FakeGatewayController(FakeGatewayControl control, GatewayStore store, GatewayProcessor processor,
                          @Value("${temandei.billing.fake.webhook-url:http://localhost:8080/api/webhooks/gateway}") String webhookUrl) {
        this.control = control;
        this.store = store;
        this.processor = processor;
        this.webhookUrl = webhookUrl;
    }

    @GetMapping
    State state(@AuthenticationPrincipal AuthenticatedUser user) {
        BillingStore.Sub sub = mine(user);
        return new State(sub.gatewayId(), control.stateOf(sub.gatewayId()), sub.status(), control.config(), control.pendingCount(),
                control.recent(sub.gatewayId(), 12), webhookUrl);
    }

    @PostMapping("/eventos")
    State emit(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody EventInput body) {
        if (!TYPES.contains(body.tipo())) {
            throw ApiException.badRequest("EVENTO_INVALIDO", "Esse evento não existe no simulador.");
        }
        control.emit(mine(user).gatewayId(), body.tipo());
        return state(user);
    }

    /** Entrega a fila no webhook da aplicacao e processa o que chegou (o job faria o mesmo, so que aos poucos). */
    @PostMapping("/entregar")
    State deliver(@AuthenticationPrincipal AuthenticatedUser user) {
        control.deliverPending(webhookUrl);
        processor.processPending();
        return state(user);
    }

    @PostMapping("/comportamento")
    State behavior(@AuthenticationPrincipal AuthenticatedUser user, @RequestBody BehaviorInput body) {
        control.setBehavior(body.duplicarProximo(), body.embaralhar(), body.falharProximos());
        return state(user);
    }

    @PostMapping("/retomar")
    State resume(@AuthenticationPrincipal AuthenticatedUser user) {
        control.resume();
        return state(user);
    }

    /** Roda a reconciliacao agora (no job ela roda a cada poucos minutos). */
    @PostMapping("/reconciliar")
    State reconcile(@AuthenticationPrincipal AuthenticatedUser user) {
        processor.reconcile(java.time.Duration.ZERO);
        return state(user);
    }

    private BillingStore.Sub mine(AuthenticatedUser user) {
        BillingStore.Sub sub = store.findByOffice(user.escritorioId()).orElseThrow(
                () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."));
        if (sub.gatewayId() == null) {
            throw ApiException.conflict("SEM_GATEWAY", "A assinatura ainda não foi criada no gateway. Tente de novo em instantes.");
        }
        return sub;
    }
}
