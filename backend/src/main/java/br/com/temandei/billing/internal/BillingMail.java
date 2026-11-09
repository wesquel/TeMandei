package br.com.temandei.billing.internal;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import br.com.temandei.notifications.EmailHtml;
import br.com.temandei.notifications.EmailSender.EmailMessage;

import org.springframework.context.MessageSource;

/**
 * Os e-mails de cobranca para os administradores do escritorio. O texto puro ({@code billing.*.corpo}) e a fonte da redacao e continua
 * como era; o HTML mostra a situacao em destaque, um quadro curto, a explicacao em dois blocos (o que acontece e como resolver) e um
 * botao para a Assinatura.
 */
final class BillingMail {

    private static final Locale PT_BR = Locale.forLanguageTag("pt-BR");

    private BillingMail() {
    }

    /**
     * Mudanca na assinatura: {@code key} e {@code billing.atraso}, {@code billing.trialfim}, {@code billing.estorno},
     * {@code billing.retorno} ou {@code billing.cancelada}.
     */
    static EmailMessage subscription(MessageSource messages, String to, String key, String adminName, String officeName, String link) {
        String subject = messages.getMessage(key + ".assunto", null, PT_BR);
        String body = messages.getMessage(key + ".corpo", new Object[] {adminName, officeName, link}, PT_BR);
        List<EmailHtml.Fact> facts = new ArrayList<>();
        if (officeName != null && !officeName.isBlank()) {
            facts.add(new EmailHtml.Fact(text(messages, "email.fact.office"), officeName));
        }
        // a situacao so entra quando acrescenta algo ao titulo ("cancelada" e "pagamento confirmado" ja dizem tudo)
        if (!key.equals("billing.retorno") && !key.equals("billing.cancelada")) {
            facts.add(new EmailHtml.Fact(text(messages, "email.fact.situation"), text(messages, "billing.situacao.consulta")));
        }
        if (key.equals("billing.cancelada")) {
            facts.add(new EmailHtml.Fact(text(messages, "email.fact.exportPeriod"), text(messages, "billing.cancelada.prazo")));
        }
        return build(messages, to, subject, body, adminName, facts, key, link);
    }

    /** Aviso de uso: {@code level} e 80 ou 100 (% do limite do plano). */
    static EmailMessage usage(MessageSource messages, String to, String adminName, String resourceName, int level, String planName,
                              String link) {
        String subject = messages.getMessage("billing.uso.assunto", new Object[] {level, resourceName}, PT_BR);
        String body = messages.getMessage("billing.uso.corpo", new Object[] {adminName, resourceName, level, planName, link}, PT_BR);
        List<EmailHtml.Fact> facts = List.of(
                new EmailHtml.Fact(text(messages, "email.fact.resource"), resourceName),
                new EmailHtml.Fact(text(messages, "email.fact.usage"), messages.getMessage("billing.uso.fato", new Object[] {level}, PT_BR)),
                new EmailHtml.Fact(text(messages, "email.fact.plan"), planName));
        return build(messages, to, subject, body, adminName, facts, "billing.uso", link);
    }

    private static EmailMessage build(MessageSource messages, String to, String subject, String body, String adminName,
                                      List<EmailHtml.Fact> facts, String key, String link) {
        EmailHtml.Builder html = EmailHtml.paraEscritorio(text(messages, "email.via.escritorio"))
                .preheader(subject)
                .greeting(messages.getMessage("notice.greeting", new Object[] {adminName}, PT_BR))
                .headline(subject)
                .facts(facts)
                .paragraph(text(messages, key + ".resumo"));
        String resolve = optional(messages, key + ".resolver");
        if (resolve != null) {
            html.paragraph(resolve);
        }
        String cta = optional(messages, key + ".cta");
        if (cta != null && link != null) {
            html.button(cta, link, text(messages, "email.cta.fallback"));
        }
        return new EmailMessage(to, subject, body, html.build(subject), Map.of());
    }

    private static String text(MessageSource messages, String key) {
        return messages.getMessage(key, null, PT_BR);
    }

    /** Texto que pode nao existir (ex.: o "pagamento confirmado" nao tem botao). */
    private static String optional(MessageSource messages, String key) {
        return messages.getMessage(key, null, null, PT_BR);
    }
}
