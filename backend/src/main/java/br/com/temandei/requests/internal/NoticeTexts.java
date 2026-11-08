package br.com.temandei.requests.internal;

import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import br.com.temandei.notifications.EmailSender.EmailMessage;

import org.springframework.context.MessageSource;
import org.springframework.stereotype.Component;

/**
 * Textos dos e-mails que o servidor monta (aviso manual, lembretes, avisos ao escritorio), todos em portugues do Brasil e
 * guardados em {@code messages.properties}. Texto puro de proposito: chega em qualquer leitor, inclusive o do celular.
 */
@Component
class NoticeTexts {

    private static final Locale PT_BR = Locale.forLanguageTag("pt-BR");
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final int SUBJECT_TITLE_MAX = 80;

    /** Um item que o cliente ainda precisa enviar (ou corrigir, quando {@code correction} vem preenchida). */
    record Line(String title, boolean required, String correction) {
    }

    /** Em que ponto da sequencia o lembrete cai; muda o tom da primeira frase. */
    enum Stage {
        FIRST, FOLLOW_UP, EVE, DUE_TODAY, OVERDUE;

        /** O passo "inicio + 0" e o primeiro aviso; os demais dependem de quantos dias faltam para o prazo. */
        static Stage of(boolean firstStep, LocalDate today, LocalDate deadline) {
            if (firstStep) {
                return FIRST;
            }
            long days = java.time.temporal.ChronoUnit.DAYS.between(today, deadline);
            if (days < 0) {
                return OVERDUE;
            }
            if (days == 0) {
                return DUE_TODAY;
            }
            return days == 1 ? EVE : FOLLOW_UP;
        }
    }

    private final MessageSource messages;

    NoticeTexts(MessageSource messages) {
        this.messages = messages;
    }

    /** Aviso que o contador manda pela tela: sem tom de lembrete, so "o que falta". */
    EmailMessage manual(String office, String clientName, String contactName, String to, String requestTitle,
                        LocalDate deadline, List<Line> lines, String link) {
        String subject = lines.size() == 1
                ? text(lines.get(0).correction() != null ? "notice.subject.one.correction" : "notice.subject.one.missing",
                        office, shorten(lines.get(0).title(), SUBJECT_TITLE_MAX))
                : text("notice.subject.many", office, lines.size());
        StringBuilder body = new StringBuilder();
        body.append(text("notice.greeting", contactName)).append("\n\n");
        body.append(text(lines.size() == 1 ? "notice.intro.one" : "notice.intro.many", office, clientName, requestTitle))
                .append("\n\n");
        appendLines(body, lines);
        appendLink(body, link);
        body.append(text("notice.deadline", deadline.format(DATE))).append('\n');
        body.append(text("notice.ignore")).append("\n\n");
        body.append(office).append('\n');
        return new EmailMessage(to, subject, body.toString(), null, Map.of());
    }

    /** Lembrete automatico: o mesmo "so o que falta", com a frase de abertura do momento e como parar. */
    EmailMessage reminder(Stage stage, String office, String clientName, String contactName, String to,
                          String requestTitle, LocalDate deadline, List<Line> lines, String link) {
        String subject = switch (stage) {
            case FIRST -> text("reminder.subject.first", office, deadline.format(DATE));
            case FOLLOW_UP -> text(lines.size() == 1 ? "reminder.subject.follow_up.one" : "reminder.subject.follow_up.many",
                    office, lines.size());
            case EVE -> text("reminder.subject.eve", office);
            case DUE_TODAY -> text("reminder.subject.due_today", office);
            case OVERDUE -> text("reminder.subject.overdue", office);
        };
        StringBuilder body = new StringBuilder();
        body.append(text("notice.greeting", contactName)).append("\n\n");
        body.append(text("reminder.intro." + stage.name().toLowerCase(Locale.ROOT), office, clientName, requestTitle,
                deadline.format(DATE))).append("\n\n");
        appendLines(body, lines);
        appendLink(body, link);
        body.append(text("notice.deadline", deadline.format(DATE))).append('\n');
        body.append(text("notice.ignore")).append("\n\n");
        body.append(office).append("\n\n");
        body.append(text(stage == Stage.FIRST ? "reminder.auto.first" : "reminder.auto", office)).append('\n');
        body.append(text("reminder.stop")).append('\n');
        return new EmailMessage(to, subject, body.toString(), null, Map.of());
    }

    /** Aviso ao contador: o cliente terminou de enviar. */
    EmailMessage completed(String to, String userName, String clientName, String requestTitle, String officeLink) {
        return new EmailMessage(to, text("office.completed.subject", clientName, shorten(requestTitle, SUBJECT_TITLE_MAX)),
                text("office.completed.body", userName, clientName, requestTitle, officeLink), null, Map.of());
    }

    /** Resumo das 8h; {@code null} quando nao ha nada que peca atencao (nao se manda e-mail vazio). */
    EmailMessage summary(String to, String userName, LocalDate day, int overdue, int toReview, int dueToday, String panelLink) {
        StringBuilder lines = new StringBuilder();
        if (overdue > 0) {
            lines.append(" - ").append(text("office.summary.overdue", overdue)).append('\n');
        }
        if (toReview > 0) {
            lines.append(" - ").append(text("office.summary.review", toReview)).append('\n');
        }
        if (dueToday > 0) {
            lines.append(" - ").append(text("office.summary.today", dueToday)).append('\n');
        }
        if (lines.isEmpty()) {
            return null;
        }
        return new EmailMessage(to, text("office.summary.subject", day.format(DATE)),
                text("office.summary.body", userName, lines.toString(), panelLink), null, Map.of());
    }

    /** O que o e-mail de onboarding precisa saber: onde o escritorio esta e para onde levar. */
    record Onboarding(String office, boolean[] done, int nextStep, long clients, long requests, long clientSends,
                      Integer trialDaysLeft, String panelLink, String subscriptionLink, String settingsLink) {
    }

    /** E-mails dos dias 0, 1, 3, 7 e 12 depois do cadastro. Texto puro, com a lista dos 3 passos marcada como esta agora. */
    EmailMessage onboarding(int step, String to, String userName, Onboarding o) {
        StringBuilder checklist = new StringBuilder();
        for (int i = 0; i < 3; i++) {
            checklist.append(o.done()[i] ? " [x] " : " [ ] ").append(text("onboarding.step." + (i + 1))).append('\n');
        }
        String next = o.nextStep() == 0 ? "" : text("onboarding.next." + o.nextStep());
        String subject;
        String body;
        switch (step) {
            case 0 -> {
                subject = text("onboarding.d0.subject");
                body = text("onboarding.d0.body", userName, o.office(), checklist.toString(), o.panelLink());
            }
            case 1 -> {
                subject = text("onboarding.d1.subject", next);
                body = text("onboarding.d1.body", userName, next, checklist.toString(), o.panelLink());
            }
            case 3 -> {
                subject = text("onboarding.d3.subject", next);
                body = text("onboarding.d3.body", userName, next, checklist.toString(), o.panelLink());
            }
            case 7 -> {
                subject = text("onboarding.d7.subject");
                body = text("onboarding.d7.body", userName, o.clients(), o.requests(), o.clientSends(),
                        o.trialDaysLeft() == null ? 0 : o.trialDaysLeft(), o.nextStep() == 0 ? "" : text("onboarding.d7.next", next),
                        o.panelLink());
            }
            default -> {
                int days = o.trialDaysLeft() == null ? 0 : o.trialDaysLeft();
                subject = text("onboarding.d12.subject", days);
                body = text("onboarding.d12.body", userName, days, o.subscriptionLink());
            }
        }
        return new EmailMessage(to, subject, body + text("onboarding.footer", o.settingsLink()), null, Map.of());
    }

    /** Ultimo passo da sequencia: o cliente nao respondeu nem depois de todos os lembretes. */
    EmailMessage silentClient(String to, String userName, String clientName, String requestTitle, LocalDate deadline,
                              String officeLink) {
        return new EmailMessage(to, text("office.alert.subject", clientName, shorten(requestTitle, SUBJECT_TITLE_MAX)),
                text("office.alert.body", userName, clientName, requestTitle, deadline.format(DATE), officeLink), null,
                Map.of());
    }

    /** Aviso aos administradores: os arquivos desta solicitacao serao apagados em breve (o protocolo permanece). */
    EmailMessage retentionWarning(String to, String userName, String clientName, String requestTitle, Instant deleteAt,
                                  int retentionDays, String requestLink) {
        String date = DATE.format(deleteAt.atZone(java.time.ZoneId.of("America/Sao_Paulo")));
        return new EmailMessage(to, text("retention.warning.subject", shorten(requestTitle, SUBJECT_TITLE_MAX), date),
                text("retention.warning.body", userName, retentionDays, clientName, requestTitle, date, requestLink), null,
                Map.of());
    }

    /** Cancelamento do escritorio: pedido recebido ou, a 7 dias do fim, o ultimo lembrete para exportar. */
    EmailMessage cancellation(String to, String userName, String officeName, Instant deleteAt, String settingsLink,
                              boolean finalWarning) {
        String date = DATE.format(deleteAt.atZone(java.time.ZoneId.of("America/Sao_Paulo")));
        return finalWarning
                ? new EmailMessage(to, text("cancel.warning.subject"), text("cancel.warning.body", userName, officeName, date,
                        settingsLink), null, Map.of())
                : new EmailMessage(to, text("cancel.requested.subject", date), text("cancel.requested.body", userName,
                        officeName, date, settingsLink), null, Map.of());
    }

    private void appendLines(StringBuilder body, List<Line> lines) {
        for (Line line : lines) {
            body.append(" - ").append(line.title());
            if (!line.required()) {
                body.append(' ').append(text("notice.line.optional"));
            }
            if (line.correction() != null) {
                body.append(" — ").append(text("notice.line.correction", line.correction()));
            }
            body.append('\n');
        }
        body.append('\n');
    }

    private void appendLink(StringBuilder body, String link) {
        if (link != null) {
            body.append(text("notice.link.with")).append('\n').append(link).append("\n\n");
        } else {
            body.append(text("notice.link.without")).append("\n\n");
        }
    }

    private String text(String key, Object... args) {
        return messages.getMessage(key, args, PT_BR);
    }

    private static String shorten(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max - 1) + "…";
    }
}
