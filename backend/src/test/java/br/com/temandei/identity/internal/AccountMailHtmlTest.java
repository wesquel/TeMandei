package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import br.com.temandei.identity.Papel;
import br.com.temandei.notifications.EmailSender;
import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.shared.config.PublicUrls;

import org.junit.jupiter.api.Test;
import org.springframework.context.support.ResourceBundleMessageSource;

/**
 * Os e-mails de conta e o convite de equipe: cada um leva o texto puro (fonte da redacao) e o HTML com o mesmo link. Com
 * {@code -Dtemandei.email.mailpit=localhost:1025} manda os sete para o Mailpit local, pelo envio de verdade, para olhar no navegador.
 */
class AccountMailHtmlTest {

    private static final String TOKEN = "tok-123_ABC";
    private static final Instant EXPIRES = Instant.parse("2026-11-15T15:00:00Z");

    private final ResourceBundleMessageSource messages = messages();
    private final List<EmailMessage> sent = new ArrayList<>();
    private final EmailSender capture = (message) -> {
        sent.add(message);
        return "id";
    };
    private final PublicUrls urls = new PublicUrls("https://temandei.com.br", "https://temandei.com.br", "contato@temandei.com.br");
    private final AccountMailer mailer = new AccountMailer(capture, messages, urls, Runnable::run);

    private static ResourceBundleMessageSource messages() {
        ResourceBundleMessageSource source = new ResourceBundleMessageSource();
        source.setBasename("messages");
        source.setDefaultEncoding("UTF-8");
        return source;
    }

    private List<EmailMessage> all() {
        mailer.sendEmailVerification("ana@ana.com.br", "Ana", TOKEN);
        mailer.sendPasswordReset("ana@ana.com.br", "Ana", TOKEN, 60);
        mailer.sendPasswordChanged("ana@ana.com.br", "Ana");
        mailer.sendEmailChange("novo@ana.com.br", "Ana", TOKEN);
        mailer.sendEmailChangeNotice("ana@ana.com.br", "Ana", "novo@ana.com.br");
        mailer.sendEmailChanged("ana@ana.com.br", "Ana", "novo@ana.com.br");
        List<EmailMessage> all = new ArrayList<>(sent);
        all.add(InviteMail.message(messages, "joao@ana.com.br", "Ana Souza", Papel.COLAB, "Ana Contabilidade", EXPIRES,
                "https://temandei.com.br/convite/" + TOKEN, "contato@temandei.com.br"));
        return all;
    }

    @Test
    void todoEmailTemTextoEHtmlSemImagemEPequeno() {
        List<EmailMessage> all = all();
        assertThat(all).hasSize(7);
        for (EmailMessage m : all) {
            assertThat(m.textBody()).as("texto de %s", m.subject()).isNotBlank();
            assertThat(m.htmlBody()).as("html de %s", m.subject()).isNotBlank().doesNotContain("<img", "<script", "<iframe");
            assertThat(m.htmlBody().getBytes(StandardCharsets.UTF_8).length).as("tamanho de %s", m.subject()).isLessThan(30_000);
            assertThat(m.htmlBody()).contains("<title>" + m.subject());
            assertThat(m.htmlBody()).as("rodape de %s: o contato humano, clicavel", m.subject())
                    .contains("Dúvidas? Escreva para", "href=\"mailto:contato@temandei.com.br\"").doesNotContain("Não responda");
        }
    }

    @Test
    void oBotaoLevaAoMesmoLinkDoTexto() {
        for (EmailMessage m : all()) {
            Matcher url = Pattern.compile("https://\\S+").matcher(m.textBody());
            if (m.subject().startsWith("O e-mail da sua conta")) { // so informa: sem link, sem botao
                assertThat(url.find()).isFalse();
                assertThat(m.htmlBody()).doesNotContain("color:#FFFFFF");
                continue;
            }
            assertThat(url.find()).as("link no texto de %s", m.subject()).isTrue();
            assertThat(m.htmlBody()).as("botao em %s", m.subject()).contains("href=\"" + url.group() + "\"", "color:#FFFFFF");
        }
    }

    @Test
    void cadaEmailTemOBotaoCerto() {
        List<EmailMessage> all = all();
        assertThat(all.get(0).htmlBody()).contains(">Confirmar meu e-mail</a>", "/verificar-email/" + TOKEN);
        assertThat(all.get(1).htmlBody()).contains(">Escolher uma senha nova</a>", "/redefinir-senha/" + TOKEN, "60 minutos");
        assertThat(all.get(2).htmlBody()).contains(">Redefinir a senha</a>", "/esqueci-senha");
        assertThat(all.get(3).htmlBody()).contains(">Confirmar o novo e-mail</a>", "/confirmar-novo-email/" + TOKEN);
        assertThat(all.get(4).htmlBody()).contains(">Redefinir a senha</a>", "n***@ana.com.br").doesNotContain("novo@ana.com.br");
    }

    @Test
    void oConviteDestacaQuemConvidouEMostraEscritorioPapelEValidade() {
        EmailMessage invite = all().get(6);
        assertThat(invite.htmlBody()).contains("<strong>Ana Souza</strong>", "<strong>Ana Contabilidade</strong>", ">Escritório</td>",
                ">Ana Contabilidade</td>", ">Seu papel</td>", ">colaborador</td>", ">Convite válido até</td>", ">15/11/2026</td>",
                ">Criar a minha senha</a>", "href=\"https://temandei.com.br/convite/" + TOKEN + "\"");
        assertThat(invite.textBody()).as("texto puro igual ao de sempre").contains("Ana Souza convidou você para usar o TeMandei como colaborador",
                "vale até 15/11/2026");
    }

    @Test
    void nomeComCaracteresEspeciaisNaoQuebraOHtml() {
        EmailMessage invite = InviteMail.message(messages, "x@y.com", "Ana <b>&</b>", Papel.ADMIN, "Escritório \"X\" <i>", EXPIRES,
                "https://temandei.com.br/convite/" + TOKEN, "contato@temandei.com.br");
        assertThat(invite.htmlBody()).doesNotContain("<b>&</b>", "<i>").contains("Ana &lt;b&gt;&amp;&lt;/b&gt;");
    }

    /** Ferramenta de desenvolvimento (desligada por padrao): manda os sete para o Mailpit local. So aceita maquina local. */
    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named = "temandei.email.mailpit", matches = ".+")
    void mandaOsExemplosParaOMailpit() throws Exception {
        String[] hostPort = System.getProperty("temandei.email.mailpit").split(":");
        assertThat(hostPort[0]).as("so o Mailpit local, nunca um servidor de verdade").isIn("localhost", "127.0.0.1");
        org.springframework.mail.javamail.JavaMailSenderImpl mailSender = new org.springframework.mail.javamail.JavaMailSenderImpl();
        mailSender.setHost(hostPort[0]);
        mailSender.setPort(Integer.parseInt(hostPort[1]));
        mailSender.getJavaMailProperties().put("mail.host", "temandei.local");
        mailSender.getJavaMailProperties().put("mail.smtp.localhost", "temandei.local");
        var constructor = Class.forName("br.com.temandei.notifications.internal.SmtpEmailSender")
                .getDeclaredConstructor(org.springframework.mail.javamail.JavaMailSender.class, String.class, String.class, String.class);
        constructor.setAccessible(true);
        EmailSender real = (EmailSender) constructor.newInstance(mailSender, "TeMandei <nao-responda@temandei.local>", "", "contato@temandei.local");
        for (EmailMessage m : all()) {
            real.send(m);
        }
    }
}
