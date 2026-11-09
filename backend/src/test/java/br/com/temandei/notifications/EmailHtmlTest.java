package br.com.temandei.notifications;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;

import org.junit.jupiter.api.Test;

class EmailHtmlTest {

    private static final String LINK = "https://temandei.com.br/r/abc-123_XYZ";

    @Test
    void textoVindoDePessoasEhEscapado() {
        String html = EmailHtml.paraCliente("Ana <b>&</b> \"Filhos\"", "via")
                .greeting("Olá, <script>alert(1)</script>!")
                .items(List.of(new EmailHtml.Item("Extrato <i>bancário</i>", "(opcional)", "corrigir \"isto\"")))
                .build("Assunto <x>");
        assertThat(html).doesNotContain("<script>", "<b>&</b>", "<i>bancário</i>", "<x>");
        assertThat(html).contains("&lt;script&gt;", "Ana &lt;b&gt;&amp;&lt;/b&gt; &quot;Filhos&quot;", "Extrato &lt;i&gt;bancário&lt;/i&gt;");
    }

    @Test
    void negritoNaoSeAninhaEEscapaOTexto() {
        String html = EmailHtml.paraCliente("Ana", "via").paragraph("Ana & Filhos pediu a Padaria Pão Quente em \"Pão\"", "Padaria Pão Quente", "Pão", "Ana & Filhos").build("a");
        assertThat(html).contains("<strong>Ana &amp; Filhos</strong> pediu a <strong>Padaria Pão Quente</strong> em &quot;<strong>Pão</strong>&quot;");
        assertThat(html).doesNotContain("<strong><strong>", "\u0001");
    }

    @Test
    void quadroDeDadosEscapaRotuloEValor() {
        String html = EmailHtml.paraEscritorio("via").facts(List.of(new EmailHtml.Fact("Cliente", "Padaria <X> & Filhos"))).build("a");
        assertThat(html).contains(">Cliente</td>", ">Padaria &lt;X&gt; &amp; Filhos</td>").doesNotContain("<X>");
    }

    @Test
    void botaoLevaAoMesmoEnderecoQueApareceDepoisPorExtenso() {
        String html = EmailHtml.paraCliente("Ana Contabilidade", "via").paragraph("Oi").button("Enviar meus documentos", LINK, "Copie:").build("a");
        assertThat(html).contains("<a href=\"" + LINK + "\"", ">Enviar meus documentos</a>", ">" + LINK + "</a>");
        assertThat(html.split("href=\"" + LINK + "\"", -1)).hasSize(3); // botão e endereço por extenso, nada mais
    }

    @Test
    void semImagemSemRastreioEPequeno() {
        String html = EmailHtml.paraEscritorio("Você recebe porque tem conta.").greeting("Olá, Ana!").paragraph("texto")
                .button("Abrir", LINK, "Copie:").footer("rodapé").build("a");
        assertThat(html).doesNotContain("<img", "<script", "<iframe", "<link ", "url(", "@import");
        assertThat(html.getBytes(StandardCharsets.UTF_8).length).isLessThan(30_000);
        assertThat(html).contains("color-scheme", "prefers-color-scheme:dark", "lang=\"pt-BR\"");
    }

    @Test
    void textoPuroViraHtmlSemDuplicarARedacao() {
        String texto = "Olá, Ana!\n\nO que pede a sua atenção hoje:\n - 2 solicitações com prazo vencido\n - 1 vence hoje\n\nAbra o painel:\n"
                + LINK + "\n\nVocê pode desligar este resumo em Minha conta.\n";
        String html = EmailHtml.fromText("Resumo do dia", texto, "Abrir o painel", "Copie:", "via");
        assertThat(html).contains(">Olá, Ana!</p>", "O que pede a sua atenção hoje:", "2 solicitações com prazo vencido", "1 vence hoje");
        assertThat(html).contains(">Abrir o painel</a>");
        assertThat(html).doesNotContain("Abra o painel:"); // frase curta que só apresentava o link: o botão já diz isso
        assertThat(html.indexOf("Você pode desligar")).isGreaterThan(html.indexOf(">Abrir o painel</a>"));
        assertThat(html).contains("O que pede a sua atenção hoje");
        // prévia da caixa de entrada: o que vem depois do cumprimento, sem endereços
        assertThat(html).contains("display:none");
    }

    @Test
    void enderecoDeEmailNoRodapeViraLinkMailtoSemOPontoFinal() {
        String html = EmailHtml.paraEscritorio("Dúvidas? Escreva para contato@temandei.com.br.").greeting("Olá!").paragraph("texto").build("a");
        assertThat(html).contains("href=\"mailto:contato@temandei.com.br\"", ">contato@temandei.com.br</a>.");
        // texto com "@" que nao e endereco (nome mascarado) nao vira link
        String masked = EmailHtml.paraEscritorio("via").paragraph("O e-mail agora é n***@ana.com.br, e todos...").build("a");
        assertThat(masked).doesNotContain("mailto:n");
    }

    @Test
    void soOPrimeiroEnderecoViraBotao() {
        String texto = "Olá, Ana!\n\nComece:\n" + LINK + "\n\nPara parar, desligue em Minha conta:\nhttps://temandei.com.br/configuracoes\n";
        String html = EmailHtml.fromText("a", texto, "Começar agora", "Copie:", "via");
        assertThat(html.split("font-weight:700;color:#FFFFFF", -1)).hasSize(2); // um único botão
        assertThat(html).contains("href=\"https://temandei.com.br/configuracoes\"");
    }

    @Test
    void checklistDoOnboardingViraListaDePassos() {
        String texto = "Olá, Ana!\n\nFaltam 3 passos:\n\n [x] Cadastrar o cliente\n [ ] Pedir os documentos\n\nComeçar agora:\n" + LINK + "\n";
        String html = EmailHtml.fromText("a", texto, "Começar agora", "Copie:", "via");
        assertThat(html).contains("&#10003;", "&#9675;", "Cadastrar o cliente", "Pedir os documentos");
    }
}
