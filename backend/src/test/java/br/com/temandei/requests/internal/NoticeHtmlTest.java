package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.requests.internal.NoticeTexts.Line;
import br.com.temandei.requests.internal.NoticeTexts.Onboarding;
import br.com.temandei.requests.internal.NoticeTexts.Stage;

import org.junit.jupiter.api.Test;
import org.springframework.context.support.ResourceBundleMessageSource;

/**
 * Todo e-mail do cliente e do escritorio leva o texto puro (a fonte da redacao) e o HTML, com o mesmo link. Com
 * {@code -Dtemandei.email.preview=<pasta>} grava os HTML para olhar no navegador.
 */
class NoticeHtmlTest {

    private static final String LINK = "https://temandei.com.br/r/abc-123_XYZ";
    private static final String PANEL = "https://temandei.com.br/solicitacoes/1";

    private final NoticeTexts texts = new NoticeTexts(messages(), new br.com.temandei.shared.config.PublicUrls("https://temandei.com.br", "https://temandei.com.br", "contato@temandei.com.br"));

    private static ResourceBundleMessageSource messages() {
        ResourceBundleMessageSource source = new ResourceBundleMessageSource();
        source.setBasename("messages");
        source.setDefaultEncoding("UTF-8");
        return source;
    }

    private static List<Line> lines() {
        return List.of(new Line("Extrato bancário", true, null), new Line("Notas fiscais emitidas", true, null),
                new Line("Comprovantes de despesas", false, null));
    }

    private List<EmailMessage> all() {
        LocalDate prazo = LocalDate.of(2026, 11, 14);
        List<EmailMessage> out = new ArrayList<>();
        out.add(texts.manual("Ana Contabilidade", "Padaria Pão Quente", "Maria", "maria@paoquente.com.br", "Fechamento mensal", prazo, lines(), LINK));
        for (Stage stage : Stage.values()) {
            out.add(texts.reminder(stage, "Ana Contabilidade", "Padaria Pão Quente", "Maria", "maria@paoquente.com.br", "Fechamento mensal", prazo,
                    stage == Stage.FIRST ? lines() : List.of(new Line("Folha de pagamento", true, null)), LINK));
        }
        out.add(texts.manual("Ana Contabilidade", "Padaria Pão Quente", "Maria", "maria@paoquente.com.br", "Fechamento mensal", prazo,
                List.of(new Line("Extrato bancário", true, "o arquivo veio cortado")), LINK));
        out.add(texts.completed("ana@ana.com.br", "Ana", "Padaria Pão Quente", "Fechamento mensal", PANEL));
        out.add(texts.summary("ana@ana.com.br", "Ana", prazo, 2, 3, 1, PANEL));
        out.add(texts.silentClient("ana@ana.com.br", "Ana", "Padaria Pão Quente", "Fechamento mensal", prazo, PANEL));
        out.add(texts.retentionWarning("ana@ana.com.br", "Ana", "Padaria Pão Quente", "Fechamento mensal", Instant.parse("2026-12-01T12:00:00Z"), 90, PANEL));
        out.add(texts.cancellation("ana@ana.com.br", "Ana", "Ana Contabilidade", Instant.parse("2026-12-01T12:00:00Z"), PANEL, false));
        out.add(texts.cancellation("ana@ana.com.br", "Ana", "Ana Contabilidade", Instant.parse("2026-12-01T12:00:00Z"), PANEL, true));
        for (int step : new int[] {0, 1, 3, 7, 12}) {
            out.add(texts.onboarding(step, "ana@ana.com.br", "Ana",
                    new Onboarding("Ana Contabilidade", new boolean[] {true, false, false}, 2, 8, 1, 0, 9, PANEL, PANEL, PANEL)));
        }
        return out;
    }

    @Test
    void todoEmailTemTextoEHtmlComOMesmoLink() throws IOException {
        List<EmailMessage> messages = all();
        Path preview = System.getProperty("temandei.email.preview") == null ? null : Path.of(System.getProperty("temandei.email.preview"));
        if (preview != null) {
            Files.createDirectories(preview);
        }
        int n = 0;
        for (EmailMessage m : messages) {
            assertThat(m.textBody()).as("texto de %s", m.subject()).isNotBlank();
            assertThat(m.htmlBody()).as("html de %s", m.subject()).isNotBlank();
            assertThat(m.htmlBody()).as("sem imagem nem script em %s", m.subject()).doesNotContain("<img", "<script", "<iframe");
            assertThat(m.htmlBody().getBytes(StandardCharsets.UTF_8).length).as("tamanho de %s", m.subject()).isLessThan(30_000);
            assertThat(m.htmlBody()).contains("<title>" + m.subject().replace("\"", "&quot;"));
            // o link do texto (a unica URL) aparece no HTML, no botao e por extenso
            java.util.regex.Matcher url = java.util.regex.Pattern.compile("https://\\S+").matcher(m.textBody());
            assertThat(url.find()).as("link no texto de %s", m.subject()).isTrue();
            assertThat(m.htmlBody()).as("link no html de %s", m.subject()).contains("href=\"" + url.group() + "\"");
            if (preview != null) {
                Files.writeString(preview.resolve(String.format("%02d.html", ++n)), m.htmlBody(), StandardCharsets.UTF_8);
                Files.writeString(preview.resolve(String.format("%02d.txt", n)), m.subject() + "\n\n" + m.textBody(), StandardCharsets.UTF_8);
            }
        }
    }

    /**
     * Ferramenta de desenvolvimento (desligada por padrao): manda todos os e-mails de exemplo, pelo mesmo envio de verdade, para o Mailpit
     * local, para olhar no navegador (http://localhost:8025). Uso: {@code -Dtemandei.email.mailpit=localhost:1025}. So aceita maquina local.
     */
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
        br.com.temandei.notifications.EmailSender sender = (br.com.temandei.notifications.EmailSender)
                constructor.newInstance(mailSender, "TeMandei <nao-responda@temandei.local>", "", "contato@temandei.local");
        for (EmailMessage m : all()) {
            // os avisos ao cliente saem "do escritorio", com as respostas para o contador e o cancelamento de inscricao (como o motor de lembretes faz)
            boolean forClient = m.to().endsWith("@paoquente.com.br");
            sender.send(forClient ? m.withSender("Ana Contabilidade", "ana@anacontabilidade.com.br").withListUnsubscribe("ana@anacontabilidade.com.br") : m);
        }
    }

    @Test
    void oTextoPuroContinuaIgualAoDeSempre() {
        EmailMessage first = texts.reminder(Stage.FIRST, "Ana Contabilidade", "Padaria Pão Quente", "Maria", "maria@paoquente.com.br",
                "Fechamento mensal", LocalDate.of(2026, 11, 14), lines(), LINK);
        assertThat(first.textBody()).contains("Olá, Maria!", " - Extrato bancário", " - Comprovantes de despesas (opcional)", "Prazo: 14/11/2026.",
                LINK, "mensagem automática do escritório Ana Contabilidade");
        assertThat(first.htmlBody()).contains("Ana Contabilidade", ">Enviar meus documentos</a>", "Prazo: 14/11/2026", "Comprovantes de despesas",
                "(opcional)", "Se já enviou, pode ignorar esta mensagem.");
    }

    @Test
    void oClienteEOEscritorioSaemEmDestaqueENaoSeRepeteONomeNoTitulo() {
        EmailMessage m = texts.reminder(Stage.FOLLOW_UP, "Ana Contabilidade", "Padaria Pão Quente", "Maria", "m@x.com",
                "Fechamento mensal — Padaria Pão Quente", LocalDate.of(2026, 11, 14), List.of(new Line("Folha de pagamento", true, null)), LINK);
        assertThat(m.htmlBody()).contains("<strong>Ana Contabilidade</strong>", "<strong>Padaria Pão Quente</strong>", "<strong>Fechamento mensal</strong>")
                .doesNotContain("Fechamento mensal — Padaria");
        assertThat(m.textBody()).as("o texto puro continua com o titulo inteiro").contains("Fechamento mensal — Padaria Pão Quente");
    }

    @Test
    void oAvisoAoEscritorioDizDeImediatoQuemEOQuadroMostraClienteESolicitacao() {
        EmailMessage m = texts.completed("ana@ana.com.br", "Ana", "Padaria Pão Quente", "Fechamento mensal — Padaria Pão Quente", PANEL);
        assertThat(m.htmlBody()).contains("Padaria Pão Quente enviou tudo o que faltava", ">Cliente</td>", ">Solicitação</td>", ">Padaria Pão Quente</td>",
                ">Fechamento mensal</td>", "Abra a solicitação para conferir os itens e aceitar.", ">Conferir a solicitação</a>");
        assertThat(m.htmlBody().indexOf("Padaria Pão Quente enviou")).isLessThan(m.htmlBody().indexOf("Abra a solicitação para conferir"));
        assertThat(m.textBody()).as("texto puro igual ao de sempre").contains("enviou tudo o que faltava em \"Fechamento mensal — Padaria Pão Quente\"");
        EmailMessage alert = texts.silentClient("ana@ana.com.br", "Ana", "Padaria Pão Quente", "Fechamento mensal — Padaria Pão Quente",
                LocalDate.of(2026, 11, 14), PANEL);
        assertThat(alert.htmlBody()).contains("Padaria Pão Quente ainda não respondeu", ">Prazo</td>", ">14/11/2026</td>");
    }

    @Test
    void nomeDoEscritorioNaoQuebraOHtml() {
        EmailMessage m = texts.reminder(Stage.FIRST, "Ana & <Filhos>", "Padaria \"X\"", "Maria", "m@x.com", "Fechamento <mensal>", LocalDate.of(2026, 11, 14),
                lines(), LINK);
        assertThat(m.htmlBody()).contains("Ana &amp; &lt;Filhos&gt;").doesNotContain("<Filhos>", "<mensal>");
    }
}
