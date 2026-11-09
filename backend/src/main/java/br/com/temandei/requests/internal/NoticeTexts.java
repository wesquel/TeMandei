package br.com.temandei.requests.internal;

import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import br.com.temandei.notifications.EmailHtml;
import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.shared.config.PublicUrls;

import org.springframework.context.MessageSource;
import org.springframework.stereotype.Component;

/**
 * Textos dos e-mails que o servidor monta (aviso manual, lembretes, avisos ao escritorio), todos em portugues do Brasil e
 * guardados em {@code messages.properties}. Cada e-mail leva o texto puro (que chega em qualquer leitor e e a fonte da redacao) e o
 * HTML com a marca e um botao para o link ({@link EmailHtml}), como multipart/alternative.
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
    private final PublicUrls urls;

    NoticeTexts(MessageSource messages, PublicUrls urls) {
        this.messages = messages;
        this.urls = urls;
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
        // no HTML o titulo vai sem o nome do cliente repetido ("Fechamento mensal — Padaria X" fica "Fechamento mensal")
        String shortTitle = withoutClient(requestTitle, clientName);
        String intro = text(lines.size() == 1 ? "notice.intro.one" : "notice.intro.many", office, clientName, shortTitle);
        String html = clientHtml(subject, office, clientName, shortTitle, contactName, intro, deadline, lines, link, List.of());
        return new EmailMessage(to, subject, body.toString(), html, Map.of());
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
        String auto = text(stage == Stage.FIRST ? "reminder.auto.first" : "reminder.auto", office);
        body.append(auto).append('\n');
        body.append(text("reminder.stop")).append('\n');
        String shortTitle = withoutClient(requestTitle, clientName);
        String intro = text("reminder.intro." + stage.name().toLowerCase(Locale.ROOT), office, clientName, shortTitle,
                deadline.format(DATE));
        String html = clientHtml(subject, office, clientName, shortTitle, contactName, intro, deadline, lines, link,
                List.of(auto, text("reminder.stop")));
        return new EmailMessage(to, subject, body.toString(), html, Map.of());
    }

    /** Aviso ao contador: o cliente terminou de enviar. */
    EmailMessage completed(String to, String userName, String clientName, String requestTitle, String officeLink) {
        String subject = text("office.completed.subject", clientName, shorten(requestTitle, SUBJECT_TITLE_MAX));
        String html = officeHtml(subject, userName, text("office.completed.headline", clientName),
                List.of(fact("email.fact.client", clientName), fact("email.fact.request", withoutClient(requestTitle, clientName))),
                text("office.completed.lead"), text("office.completed.cta"), officeLink, text("office.completed.note"));
        return new EmailMessage(to, subject, text("office.completed.body", userName, clientName, requestTitle, officeLink), html, Map.of());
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
        return office(to, text("office.summary.subject", day.format(DATE)),
                text("office.summary.body", userName, lines.toString(), panelLink), "office.summary.cta");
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
        return office(to, subject, body + text("onboarding.footer", o.settingsLink()), "onboarding.d" + step + ".cta");
    }

    /** Ultimo passo da sequencia: o cliente nao respondeu nem depois de todos os lembretes. */
    EmailMessage silentClient(String to, String userName, String clientName, String requestTitle, LocalDate deadline,
                              String officeLink) {
        String subject = text("office.alert.subject", clientName, shorten(requestTitle, SUBJECT_TITLE_MAX));
        String html = officeHtml(subject, userName, text("office.alert.headline", clientName),
                List.of(fact("email.fact.client", clientName), fact("email.fact.request", withoutClient(requestTitle, clientName)),
                        fact("email.fact.deadline", deadline.format(DATE))),
                text("office.alert.lead"), text("office.alert.cta"), officeLink, null);
        return new EmailMessage(to, subject, text("office.alert.body", userName, clientName, requestTitle, deadline.format(DATE), officeLink),
                html, Map.of());
    }

    /** Aviso aos administradores: os arquivos desta solicitacao serao apagados em breve (o protocolo permanece). */
    EmailMessage retentionWarning(String to, String userName, String clientName, String requestTitle, Instant deleteAt,
                                  int retentionDays, String requestLink) {
        String date = DATE.format(deleteAt.atZone(java.time.ZoneId.of("America/Sao_Paulo")));
        String subject = text("retention.warning.subject", shorten(requestTitle, SUBJECT_TITLE_MAX), date);
        String html = officeHtml(subject, userName, text("retention.warning.headline", clientName, date),
                List.of(fact("email.fact.client", clientName), fact("email.fact.request", withoutClient(requestTitle, clientName)),
                        fact("email.fact.deleteAt", date)),
                text("retention.warning.lead", retentionDays), text("retention.warning.cta"), requestLink, null);
        return new EmailMessage(to, subject, text("retention.warning.body", userName, retentionDays, clientName, requestTitle, date, requestLink),
                html, Map.of());
    }

    /** Cancelamento do escritorio: pedido recebido ou, a 7 dias do fim, o ultimo lembrete para exportar. */
    EmailMessage cancellation(String to, String userName, String officeName, Instant deleteAt, String settingsLink,
                              boolean finalWarning) {
        String date = DATE.format(deleteAt.atZone(java.time.ZoneId.of("America/Sao_Paulo")));
        return finalWarning
                ? office(to, text("cancel.warning.subject"), text("cancel.warning.body", userName, officeName, date, settingsLink),
                        "cancel.warning.cta")
                : office(to, text("cancel.requested.subject", date), text("cancel.requested.body", userName, officeName, date,
                        settingsLink), "cancel.requested.cta");
    }

    /** E-mail ao escritorio: o texto puro de sempre mais o HTML da marca, gerado a partir dele (a redacao nao se repete). */
    private EmailMessage office(String to, String subject, String body, String ctaKey) {
        String html = EmailHtml.fromText(subject, body, text(ctaKey), text("email.cta.fallback"), text("email.via.escritorio", urls.contactEmail()));
        return new EmailMessage(to, subject, body, html, Map.of());
    }

    /** Tira do fim do titulo o nome do cliente ("Fechamento mensal — Padaria X" → "Fechamento mensal"): no HTML ele ja esta em destaque. */
    private static String withoutClient(String title, String clientName) {
        for (String separator : new String[] {" — ", " – ", " - "}) {
            String suffix = separator + clientName;
            if (title.endsWith(suffix) && title.length() > suffix.length()) {
                return title.substring(0, title.length() - suffix.length());
            }
        }
        return title;
    }

    private EmailHtml.Fact fact(String labelKey, String value) {
        return new EmailHtml.Fact(text(labelKey), value);
    }

    /**
     * HTML do aviso ao escritorio sobre um cliente: a frase de destaque diz logo quem e o que aconteceu, o quadro mostra o cliente e a
     * solicitacao, e so depois vem a instrucao e o botao.
     */
    private String officeHtml(String subject, String userName, String headline, List<EmailHtml.Fact> facts, String lead, String ctaLabel,
                              String link, String note) {
        EmailHtml.Builder html = EmailHtml.paraEscritorio(text("email.via.escritorio", urls.contactEmail()))
                .preheader(headline)
                .greeting(text("notice.greeting", userName))
                .headline(headline)
                .facts(facts)
                .paragraph(lead)
                .button(ctaLabel, link, text("email.cta.fallback"));
        if (note != null) {
            html.muted(note);
        }
        return html.build(subject);
    }

    /** HTML do aviso ao cliente: o escritorio no topo (e em negrito no texto), os itens em lista, o prazo, o botao e, no rodape, como parar. */
    private String clientHtml(String subject, String office, String clientName, String shortTitle, String contactName, String intro,
                              LocalDate deadline, List<Line> lines, String link, List<String> footerLines) {
        List<EmailHtml.Item> items = new ArrayList<>();
        for (Line line : lines) {
            items.add(new EmailHtml.Item(line.title(), line.required() ? null : text("notice.line.optional"),
                    line.correction() == null ? null : text("notice.line.correction", line.correction())));
        }
        boolean onlyCorrections = !lines.isEmpty() && lines.stream().allMatch((l) -> l.correction() != null);
        EmailHtml.Builder html = EmailHtml.paraCliente(office, text("email.via.cliente"))
                .preheader(shorten(intro, 110))
                .greeting(text("notice.greeting", contactName))
                .paragraph(intro, office, clientName, shortTitle)
                .items(items)
                .pill(text("notice.deadline", deadline.format(DATE)).replaceAll("\\.$", ""));
        if (link != null) {
            html.button(text(onlyCorrections ? "notice.cta.correction" : "notice.cta"), link, text("email.cta.fallback"));
        } else {
            html.paragraph(text("notice.link.without"));
        }
        html.muted(text("notice.ignore")).signature(office);
        footerLines.forEach(html::footer);
        return html.build(subject);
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
