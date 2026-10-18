package br.com.coleta.requests.internal;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

import br.com.coleta.notifications.EmailSender.EmailMessage;

/**
 * Texto do aviso que o escritorio manda ao cliente ("so o que falta"). Simples de proposito: texto puro, o item pedido e, se o
 * escritorio quiser, o link. A mesma redacao e usada na copia e no WhatsApp da tela.
 */
final class RequestNotices {

    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private RequestNotices() {
    }

    /** Um item que o cliente ainda precisa enviar (ou corrigir, quando {@code correction} vem preenchida). */
    record Line(String title, boolean required, String correction) {
    }

    static EmailMessage build(String office, String clientName, String contactName, String to, String requestTitle,
                              LocalDate deadline, List<Line> lines, String link) {
        String subject = lines.size() == 1
                ? office + ": " + (lines.get(0).correction() != null ? "precisa corrigir" : "falta enviar") + " \""
                        + shorten(lines.get(0).title(), 80) + "\""
                : office + ": faltam " + lines.size() + " itens";

        StringBuilder body = new StringBuilder();
        body.append("Olá, ").append(contactName).append("!\n\n");
        body.append(office).append(lines.size() == 1 ? " ainda precisa de um item de " : " ainda precisa de alguns itens de ")
                .append(clientName).append(" em \"").append(requestTitle).append("\":\n\n");
        for (Line line : lines) {
            body.append(" - ").append(line.title()).append(line.required() ? "" : " (opcional)");
            if (line.correction() != null) {
                body.append(" — precisa de correção: ").append(line.correction());
            }
            body.append('\n');
        }
        body.append('\n');
        if (link != null) {
            body.append("Abra a solicitação por aqui e toque nos itens, é rápido:\n").append(link).append("\n\n");
        } else {
            body.append("Use o mesmo link da solicitação que enviamos antes.\n\n");
        }
        body.append("Prazo: ").append(deadline.format(DATE)).append(".\n");
        body.append("Se já enviou, pode ignorar esta mensagem.\n\n");
        body.append(office).append('\n');
        return new EmailMessage(to, subject, body.toString(), null, Map.of());
    }

    private static String shorten(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max - 1) + "…";
    }
}
