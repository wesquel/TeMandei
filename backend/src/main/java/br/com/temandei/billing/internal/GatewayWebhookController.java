package br.com.temandei.billing.internal;

import java.util.Map;

import br.com.temandei.billing.InvalidWebhookException;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Entrada dos webhooks do gateway de pagamento. Confere a assinatura, grava o evento e responde 200 SEM processar: quem processa e o
 * job (assim uma demora ou um erro no processamento nunca faz o gateway reenviar nem pausar a fila). Evento repetido tambem volta
 * 200. Assinatura invalida: 401; corpo ilegivel: 400. Nada do corpo e devolvido ou registrado em log.
 */
@RestController
@RequestMapping("/api/webhooks/gateway")
class GatewayWebhookController {

    private final GatewayProcessor processor;

    GatewayWebhookController(GatewayProcessor processor) {
        this.processor = processor;
    }

    @PostMapping
    ResponseEntity<Void> receive(@RequestBody String body, @RequestHeader Map<String, String> headers) {
        try {
            processor.receive(body, headers);
            return ResponseEntity.ok().build();
        } catch (InvalidWebhookException e) {
            return ResponseEntity.status(e.reason() == InvalidWebhookException.Reason.BAD_SIGNATURE
                    ? HttpStatus.UNAUTHORIZED : HttpStatus.BAD_REQUEST).build();
        }
    }
}
