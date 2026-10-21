package br.com.temandei.identity.internal;

import java.util.Locale;
import java.util.concurrent.Executor;

import br.com.temandei.notifications.EmailSender;
import br.com.temandei.shared.config.PublicUrls;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.MessageSource;
import org.springframework.stereotype.Component;

/**
 * Os e-mails da conta (confirmar e-mail, redefinir senha, senha alterada). Texto puro, em {@code messages.properties}.
 * Falha de envio nunca derruba a acao: o log guarda so a classe do erro (a mensagem do SMTP traz o endereco).
 * O envio sai da thread da requisicao, para que "esqueci a senha" demore igual exista a conta ou nao.
 */
@Component
class AccountMailer {

    private static final Logger LOG = LoggerFactory.getLogger(AccountMailer.class);
    private static final Locale PT_BR = Locale.forLanguageTag("pt-BR");

    private final EmailSender sender;
    private final MessageSource messages;
    private final PublicUrls urls;
    private final Executor executor;

    AccountMailer(EmailSender sender, MessageSource messages, PublicUrls urls, @Qualifier("accountMailExecutor") Executor executor) {
        this.sender = sender;
        this.messages = messages;
        this.urls = urls;
        this.executor = executor;
    }

    void sendPasswordReset(String to, String name, String token, int validityMinutes) {
        send(to, "account.reset.subject", new Object[] {}, "account.reset.body",
                new Object[] {name, urls.passwordResetLink(token), validityMinutes});
    }

    void sendEmailVerification(String to, String name, String token) {
        send(to, "account.verify.subject", new Object[] {}, "account.verify.body",
                new Object[] {name, urls.emailVerificationLink(token)});
    }

    /** Vai para o endereco NOVO: o e-mail da conta so muda quando este link for aberto. */
    void sendEmailChange(String newAddress, String name, String token) {
        send(newAddress, "account.emailChange.subject", new Object[] {}, "account.emailChange.body",
                new Object[] {name, urls.emailChangeLink(token)});
    }

    /** Vai para o endereco ATUAL: avisa do pedido para quem nao pediu poder reagir (trocar a senha). */
    void sendEmailChangeNotice(String currentAddress, String name, String newAddress) {
        send(currentAddress, "account.emailChangeNotice.subject", new Object[] {}, "account.emailChangeNotice.body",
                new Object[] {name, mask(newAddress), urls.officeUrl().replaceAll("/$", "") + "/esqueci-senha"});
    }

    void sendEmailChanged(String oldAddress, String name, String newAddress) {
        send(oldAddress, "account.emailChanged.subject", new Object[] {}, "account.emailChanged.body",
                new Object[] {name, mask(newAddress)});
    }

    /** "m***@dominio.com": o aviso mostra pra onde foi, sem entregar o endereco inteiro. */
    static String mask(String address) {
        int at = address.indexOf('@');
        return at <= 1 ? address : address.charAt(0) + "***" + address.substring(at);
    }

    void sendPasswordChanged(String to, String name) {
        send(to, "account.changed.subject", new Object[] {}, "account.changed.body",
                new Object[] {name, urls.officeUrl().replaceAll("/$", "") + "/esqueci-senha"});
    }

    private void send(String to, String subjectKey, Object[] subjectArgs, String bodyKey, Object[] bodyArgs) {
        String subject = messages.getMessage(subjectKey, subjectArgs, PT_BR);
        String body = messages.getMessage(bodyKey, bodyArgs, PT_BR);
        executor.execute(() -> {
            try {
                sender.send(new EmailSender.EmailMessage(to, subject, body, null, null));
            } catch (RuntimeException e) {
                LOG.warn("Nao foi possivel enviar o e-mail da conta ({}): {}", subjectKey, e.getClass().getSimpleName());
            }
        });
    }
}
