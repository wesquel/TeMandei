package br.com.temandei.identity.internal;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

import br.com.temandei.identity.Papel;
import br.com.temandei.notifications.EmailHtml;
import br.com.temandei.notifications.EmailSender.EmailMessage;

import org.springframework.context.MessageSource;

/**
 * O e-mail de convite para a equipe. O texto puro ({@code email.convite.corpo}) e a fonte da redacao; o HTML mostra quem convidou,
 * em destaque, e o que o convite traz (escritorio, papel e validade) num quadro, com um botao para criar a senha.
 */
final class InviteMail {

    private static final Locale PT_BR = Locale.forLanguageTag("pt-BR");
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy").withZone(ZoneId.of("America/Sao_Paulo"));

    private InviteMail() {
    }

    static EmailMessage message(MessageSource messages, String to, String inviterName, Papel papel, String officeName, Instant expiresAt,
                                String link, String contactEmail) {
        String role = text(messages, "email.papel." + papel.name());
        String subject = messages.getMessage("email.convite.assunto", new Object[] {inviterName}, PT_BR);
        String body = messages.getMessage("email.convite.corpo", new Object[] {inviterName, role, officeName, DATE.format(expiresAt), link}, PT_BR);
        String lead = messages.getMessage("email.convite.lead", new Object[] {inviterName, officeName}, PT_BR);
        String html = EmailHtml.paraEscritorio(messages.getMessage("email.via.convite", new Object[] {contactEmail}, PT_BR))
                .preheader(lead)
                .greeting(text(messages, "email.convite.saudacao"))
                .paragraph(lead, inviterName, officeName)
                .facts(List.of(
                        new EmailHtml.Fact(text(messages, "email.fact.office"), officeName),
                        new EmailHtml.Fact(text(messages, "email.fact.role"), role),
                        new EmailHtml.Fact(text(messages, "email.fact.validUntil"), DATE.format(expiresAt))))
                .button(text(messages, "email.convite.cta"), link, text(messages, "email.cta.fallback"))
                .muted(text(messages, "email.convite.nota"))
                .build(subject);
        return new EmailMessage(to, subject, body, html, null);
    }

    private static String text(MessageSource messages, String key) {
        return messages.getMessage(key, null, PT_BR);
    }
}
