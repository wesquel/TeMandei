package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import br.com.temandei.notifications.EmailSender;
import br.com.temandei.notifications.EmailSender.EmailMessage;

import org.junit.jupiter.api.Test;
import org.springframework.context.support.ResourceBundleMessageSource;

/**
 * Os e-mails de cobranca: texto puro (fonte da redacao) e HTML com o mesmo link. Com {@code -Dtemandei.email.mailpit=localhost:1025}
 * manda os seis para o Mailpit local, pelo envio de verdade, para olhar no navegador.
 */
class BillingMailHtmlTest {

    private static final String LINK = "https://temandei.com.br/assinatura";
    private static final String CONTACT = "contato@temandei.com.br";

    private final ResourceBundleMessageSource messages = messages();

    private static ResourceBundleMessageSource messages() {
        ResourceBundleMessageSource source = new ResourceBundleMessageSource();
        source.setBasename("messages");
        source.setDefaultEncoding("UTF-8");
        return source;
    }

    private List<EmailMessage> all() {
        return List.of(
                BillingMail.usage(messages, "ana@ana.com.br", "Ana", "CLIENTES", "clientes ativos no mês", 80, "Essencial", LINK, CONTACT),
                BillingMail.subscription(messages, "ana@ana.com.br", "billing.atraso", "Ana", "Ana Contabilidade", LINK, CONTACT),
                BillingMail.subscription(messages, "ana@ana.com.br", "billing.trialfim", "Ana", "Ana Contabilidade", LINK, CONTACT),
                BillingMail.subscription(messages, "ana@ana.com.br", "billing.estorno", "Ana", "Ana Contabilidade", LINK, CONTACT),
                BillingMail.subscription(messages, "ana@ana.com.br", "billing.retorno", "Ana", "Ana Contabilidade", LINK, CONTACT),
                BillingMail.subscription(messages, "ana@ana.com.br", "billing.cancelada", "Ana", "Ana Contabilidade", LINK, CONTACT));
    }

    @Test
    void todoEmailTemTextoEHtmlSemImagemEPequeno() {
        List<EmailMessage> all = all();
        assertThat(all).hasSize(6);
        for (EmailMessage m : all) {
            assertThat(m.textBody()).as("texto de %s", m.subject()).isNotBlank();
            assertThat(m.htmlBody()).as("html de %s", m.subject()).isNotBlank().doesNotContain("<img", "<script", "<iframe");
            assertThat(m.htmlBody().getBytes(StandardCharsets.UTF_8).length).as("tamanho de %s", m.subject()).isLessThan(30_000);
            assertThat(m.htmlBody()).contains("<title>" + m.subject(), ">Olá, Ana!</p>");
        }
    }

    @Test
    void oBotaoLevaAoMesmoLinkDoTexto() {
        for (EmailMessage m : all()) {
            Matcher url = Pattern.compile("https://\\S+").matcher(m.textBody());
            if (m.subject().startsWith("Pagamento confirmado")) { // so informa: o texto nao tem link, o HTML nao tem botao
                assertThat(url.find()).isFalse();
                assertThat(m.htmlBody()).doesNotContain("color:#FFFFFF");
                continue;
            }
            assertThat(url.find()).as("link no texto de %s", m.subject()).isTrue();
            assertThat(m.htmlBody()).as("botao em %s", m.subject()).contains("href=\"" + url.group() + "\"", "color:#FFFFFF");
        }
    }

    @Test
    void cadaEmailDizDeImediatoOQueAconteceEMostraOQuadro() {
        List<EmailMessage> all = all();
        assertThat(all.get(0).htmlBody()).contains("Você chegou a 80% do limite de clientes ativos no mês", ">Recurso</td>", ">clientes ativos no mês</td>",
                ">Uso</td>", ">80% do limite do plano</td>", ">Plano</td>", ">Essencial</td>", ">Ver o uso e trocar de plano</a>");
        assertThat(all.get(1).htmlBody()).contains("O pagamento da assinatura está em atraso", ">Escritório</td>", ">Ana Contabilidade</td>",
                ">Situação</td>", ">Só consulta e exportação</td>", ">Ver a assinatura</a>", "Quando o pagamento for confirmado, o acesso volta na hora.");
        assertThat(all.get(2).htmlBody()).contains("O teste grátis terminou", ">Assinar ou pagar a fatura</a>");
        assertThat(all.get(3).htmlBody()).contains("estornado ou contestado", "chargeback", "Se foi engano, pague a fatura em aberto");
        assertThat(all.get(4).htmlBody()).contains("Pagamento confirmado", ">Ana Contabilidade</td>").doesNotContain(">Situação</td>");
        assertThat(all.get(5).htmlBody()).contains("Assinatura cancelada", ">Prazo para exportar</td>", ">30 dias</td>", ">Assinar de novo</a>")
                .doesNotContain(">Situação</td>");
    }

    @Test
    void oAvisoDeArmazenamentoDizQueOsClientesContinuamEnviando() {
        EmailMessage m = BillingMail.usage(messages, "ana@ana.com.br", "Ana", "ARMAZENAMENTO", "armazenamento", 100, "Essencial", LINK, CONTACT);
        assertThat(m.htmlBody()).contains("Você chegou a 100% do limite de armazenamento", "Seus clientes continuam enviando arquivos normalmente",
                "Diminua os dias de retenção em Configurações", ">Ver o uso e trocar de plano</a>").doesNotContain("não dá para incluir mais");
        assertThat(m.textBody()).contains("Seus clientes continuam enviando arquivos normalmente", "150%").doesNotContain("não dá para incluir mais");
        // os outros recursos mantem o texto de sempre
        EmailMessage clients = BillingMail.usage(messages, "ana@ana.com.br", "Ana", "CLIENTES", "clientes ativos no mês", 100, "Essencial", LINK, CONTACT);
        assertThat(clients.htmlBody()).contains("Passando de 10% acima do limite, não dá para incluir mais.");
    }

    @Test
    void textoPuroContinuaIgualAoDeSempre() {
        assertThat(all().get(1).textBody()).contains("Olá, Ana!", "Não identificamos o pagamento da assinatura de Ana Contabilidade.", "Veja a assinatura:", LINK);
    }

    @Test
    void nomeDoEscritorioNaoQuebraOHtml() {
        EmailMessage m = BillingMail.subscription(messages, "a@b.com", "billing.atraso", "Ana <b>", "Escritório \"X\" & <i>Filhos</i>", LINK, CONTACT);
        assertThat(m.htmlBody()).doesNotContain("<i>Filhos</i>", "Ana <b>").contains("Escritório &quot;X&quot; &amp; &lt;i&gt;Filhos&lt;/i&gt;");
    }

    /** Ferramenta de desenvolvimento (desligada por padrao): manda os seis para o Mailpit local. So aceita maquina local. */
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
