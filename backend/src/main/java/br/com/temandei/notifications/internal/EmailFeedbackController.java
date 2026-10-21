package br.com.temandei.notifications.internal;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

import br.com.temandei.notifications.EmailFeedback;

import tools.jackson.databind.json.JsonMapper;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Entrada dos retornos do provedor de e-mail (bounce e reclamacao). Na Fase B o SNS chama esta rota; aqui ela ja funciona
 * com o mesmo formato, protegida por um segredo compartilhado ({@code temandei.mail.webhook-secret}). Sem segredo configurado a
 * rota responde 404, como se nao existisse. O corpo nunca e ecoado nem registrado: so o tipo e o numero de enderecos.
 */
@RestController
@RequestMapping("/api/webhooks/email")
class EmailFeedbackController {

    private static final Logger LOG = LoggerFactory.getLogger(EmailFeedbackController.class);

    private final SesFeedbackParser parser;
    private final ApplicationEventPublisher events;
    private final byte[] secret;

    EmailFeedbackController(JsonMapper json, ApplicationEventPublisher events,
                            @Value("${temandei.mail.webhook-secret:}") String secret) {
        this.parser = new SesFeedbackParser(json);
        this.events = events;
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    @PostMapping
    ResponseEntity<Void> receive(@RequestHeader(name = "X-Webhook-Secret", required = false) String provided,
                                 @RequestBody String payload) {
        if (secret.length == 0) {
            return ResponseEntity.notFound().build();
        }
        if (provided == null || !MessageDigest.isEqual(secret, provided.getBytes(StandardCharsets.UTF_8))) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        EmailFeedback feedback;
        try {
            feedback = parser.parse(payload).orElse(null);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().build();
        }
        if (feedback != null) {
            LOG.info("Retorno de e-mail: {} ({} endereco(s))", feedback.kind(), feedback.addresses().size());
            events.publishEvent(feedback);
        }
        return ResponseEntity.noContent().build();
    }
}
