package br.com.temandei.notifications.internal;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import br.com.temandei.notifications.EmailFeedback;
import br.com.temandei.notifications.EmailFeedback.Kind;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Le a notificacao de bounce/reclamacao no formato do Amazon SES, que e o da Fase B. Aceita o JSON direto ou embrulhado no
 * envelope do SNS (campo {@code Message} com o JSON dentro). Cobertas por fixtures em {@code src/test/resources/email-feedback}.
 */
final class SesFeedbackParser {

    private final JsonMapper json;

    SesFeedbackParser(JsonMapper json) {
        this.json = json;
    }

    /** Vazio quando o JSON nao e uma notificacao que interessa (por exemplo, entrega bem-sucedida). */
    Optional<EmailFeedback> parse(String payload) {
        JsonNode root = json.readTree(payload);
        if (root.path("Message").isString()) {
            root = json.readTree(root.path("Message").asString(""));
        }
        String type = root.path("notificationType").asString(root.path("eventType").asString(""));
        String messageId = root.path("mail").path("messageId").asString("");
        if (messageId.isBlank()) {
            return Optional.empty();
        }
        return switch (type) {
            case "Bounce" -> {
                JsonNode bounce = root.path("bounce");
                boolean permanent = bounce.path("bounceType").asString("").equals("Permanent");
                yield Optional.of(new EmailFeedback(messageId, permanent ? Kind.BOUNCE_PERMANENT : Kind.BOUNCE_TRANSIENT,
                        addresses(bounce.path("bouncedRecipients")),
                        bounce.path("bounceSubType").asString("")));
            }
            case "Complaint" -> {
                JsonNode complaint = root.path("complaint");
                yield Optional.of(new EmailFeedback(messageId, Kind.COMPLAINT,
                        addresses(complaint.path("complainedRecipients")),
                        complaint.path("complaintFeedbackType").asString("")));
            }
            default -> Optional.empty();
        };
    }

    private static List<String> addresses(JsonNode recipients) {
        List<String> out = new ArrayList<>();
        recipients.values().forEach(r -> {
            String address = r.path("emailAddress").asString("");
            if (!address.isBlank()) {
                out.add(address.trim().toLowerCase(java.util.Locale.ROOT));
            }
        });
        return out;
    }
}
