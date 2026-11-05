package br.com.temandei.notifications.internal;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.regex.Pattern;

import br.com.temandei.notifications.EmailFeedback;

import tools.jackson.databind.json.JsonMapper;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Entrada dos retornos do provedor de e-mail (bounce e reclamacao). O SES entrega pelo SNS, que so sabe chamar um endereco https:
 * <b>nao manda cabecalho personalizado</b>, so aceita usuario e senha no proprio endereco ({@code https://sns:SEGREDO@dominio/...}),
 * que chegam como {@code Authorization: Basic}. Por isso o segredo compartilhado ({@code temandei.mail.webhook-secret}) vale de duas
 * formas: o cabecalho {@code X-Webhook-Secret} (testes e outros provedores) ou a senha do Basic (o usuario e ignorado). Sem segredo
 * configurado a rota responde 404, como se nao existisse. O corpo nunca e ecoado nem registrado: so o tipo e o numero de enderecos.
 * <p>
 * O SNS tambem manda, uma vez, a mensagem {@code SubscriptionConfirmation}, e so entrega depois que o destino abre o link dela. A
 * rota abre o link, mas <b>so se for https e do dominio do SNS</b> ({@code sns.<regiao>.amazonaws.com}), para a rota nao virar um
 * jeito de fazer o servidor visitar enderecos escolhidos por quem manda a mensagem.
 * <p>
 * Nao conferimos a assinatura digital das mensagens do SNS: a autenticacao e o segredo no endereco, que so a AWS e nos conhecemos.
 */
@RestController
@RequestMapping("/api/webhooks/email")
class EmailFeedbackController {

    private static final Logger LOG = LoggerFactory.getLogger(EmailFeedbackController.class);
    private static final Pattern SNS_HOST = Pattern.compile("^sns\\.[a-z0-9-]+\\.amazonaws\\.com(\\.cn)?$");

    private final JsonMapper json;
    private final SesFeedbackParser parser;
    private final ApplicationEventPublisher events;
    private final SnsSubscriptionConfirmer confirmer;
    private final byte[] secret;

    EmailFeedbackController(JsonMapper json, ApplicationEventPublisher events, SnsSubscriptionConfirmer confirmer,
                            @Value("${temandei.mail.webhook-secret:}") String secret) {
        this.json = json;
        this.parser = new SesFeedbackParser(json);
        this.events = events;
        this.confirmer = confirmer;
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    @PostMapping
    ResponseEntity<Void> receive(@RequestHeader(name = "X-Webhook-Secret", required = false) String provided,
                                 @RequestHeader(name = HttpHeaders.AUTHORIZATION, required = false) String authorization,
                                 @RequestHeader(name = "x-amz-sns-message-type", required = false) String snsType,
                                 @RequestBody String payload) {
        if (secret.length == 0) {
            return ResponseEntity.notFound().build();
        }
        if (!authorized(provided, authorization)) {
            // O SNS so manda o usuario e a senha do endereco depois de um 401 que DESAFIA (WWW-Authenticate: Basic); sem o desafio ele insiste sem credenciais.
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).header(HttpHeaders.WWW_AUTHENTICATE, "Basic realm=\"email-feedback\"").build();
        }
        if ("SubscriptionConfirmation".equals(snsType)) {
            return confirmSubscription(payload);
        }
        if ("UnsubscribeConfirmation".equals(snsType)) {
            return ResponseEntity.noContent().build();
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

    private boolean authorized(String header, String authorization) {
        return matches(header) || matches(basicPassword(authorization));
    }

    private boolean matches(String candidate) {
        return candidate != null && MessageDigest.isEqual(secret, candidate.getBytes(StandardCharsets.UTF_8));
    }

    /** A senha de {@code Authorization: Basic base64(usuario:senha)}; nulo quando o cabecalho falta ou esta mal formado. */
    private static String basicPassword(String authorization) {
        if (authorization == null || !authorization.regionMatches(true, 0, "Basic ", 0, 6)) {
            return null;
        }
        try {
            String decoded = new String(Base64.getDecoder().decode(authorization.substring(6).trim()), StandardCharsets.UTF_8);
            int colon = decoded.indexOf(':');
            return colon < 0 ? null : decoded.substring(colon + 1);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private ResponseEntity<Void> confirmSubscription(String payload) {
        URI url;
        try {
            url = URI.create(json.readTree(payload).path("SubscribeURL").asString(""));
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().build();
        }
        boolean fromSns = "https".equalsIgnoreCase(url.getScheme()) && url.getHost() != null
                && SNS_HOST.matcher(url.getHost()).matches() && url.getUserInfo() == null
                && (url.getPort() == -1 || url.getPort() == 443);
        if (!fromSns) {
            LOG.warn("Confirmacao de assinatura do SNS recusada: o endereco nao e do SNS");
            return ResponseEntity.badRequest().build();
        }
        try {
            confirmer.confirm(url);
        } catch (RuntimeException e) {
            // o SNS repete a confirmacao quando a resposta nao e 2xx
            LOG.warn("Nao foi possivel confirmar a assinatura do SNS: {}", e.getClass().getSimpleName());
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY).build();
        }
        LOG.info("Assinatura do SNS confirmada");
        return ResponseEntity.noContent().build();
    }
}
