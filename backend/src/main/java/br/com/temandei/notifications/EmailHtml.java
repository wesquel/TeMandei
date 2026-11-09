package br.com.temandei.notifications;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Monta o HTML dos e-mails do TeMandei. O texto puro continua sendo enviado junto (multipart/alternative) e é a fonte da redação: o
 * HTML só o apresenta melhor, com a marca e um botão para o link.
 * <p>
 * Escolhas para chegar bem e não parecer propaganda: nenhuma imagem (nada some quando o programa de e-mail bloqueia imagens; o
 * logotipo é texto), uma coluna de 600 px, estilos dentro das tags (programas de e-mail ignoram folhas de estilo externas), fontes do
 * sistema, um único botão, link sempre visível por extenso logo abaixo dele, sem rastreamento, tema escuro por {@code prefers-color-scheme}.
 * Todo texto vindo de pessoas (nome do escritório, do cliente, do item) passa por {@link #esc(String)}.
 */
public final class EmailHtml {

    private static final String PRIMARY = "#0013B7";
    private static final String INK = "#1F2133";
    private static final String MUTED = "#565A74";
    private static final String PAGE = "#F4F5FA";
    private static final String LINE = "#E1E4EE";
    private static final String SOFT = "#E6E8FB";
    private static final String ALERT = "#9A4A00";
    private static final String GOOD = "#117A4C";
    private static final String FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    private static final Pattern URL = Pattern.compile("https?://[^\\s<>\"]+");
    /** Endereco http(s) (grupo 1) ou de e-mail (grupo 2) dentro de um texto corrido. */
    private static final Pattern URL_OR_EMAIL = Pattern.compile("(https?://[^\\s<>\"]+)|([\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+)");
    /** Caractere de controle que nunca aparece em texto de e-mail: marca o lugar de um trecho em negrito durante a troca. */
    private static final String PLACEHOLDER = "\u0001";

    private EmailHtml() {
    }

    /** Uma linha do quadro de dados: o rótulo (ex.: "Cliente") e o valor (ex.: "Padaria Pão Quente"). */
    public record Fact(String label, String value) {
    }

    /** Um item da lista (o que falta enviar): o título, uma observação discreta (ex.: "(opcional)") e um aviso (ex.: o que corrigir). */
    public record Item(String text, String note, String alert) {
        public static Item of(String text) {
            return new Item(text, null, null);
        }
    }

    /**
     * Cabeçalho com o nome do escritório (e-mail ao cliente: ele chega "de" o escritório). {@code via} é a frase que fica antes da marca
     * TeMandei no rodapé (ex.: "Enviado em nome do escritório pelo").
     */
    public static Builder paraCliente(String office, String via) {
        return new Builder(office, via, false);
    }

    /** Cabeçalho com a marca TeMandei (e-mail ao escritório); {@code via} é a frase do rodapé (sem marca depois, ela já está no topo). */
    public static Builder paraEscritorio(String via) {
        return new Builder(null, via, true);
    }

    public static final class Builder {
        private final StringBuilder body = new StringBuilder();
        private final String headerOffice;
        private final String via;
        private final boolean wordmark;
        private final List<String> footer = new ArrayList<>();
        private String preheader = "";
        private boolean empty = true;

        private Builder(String headerOffice, String via, boolean wordmark) {
            this.headerOffice = headerOffice;
            this.via = via;
            this.wordmark = wordmark;
        }

        /** Texto que aparece na prévia da caixa de entrada, ao lado do assunto. */
        public Builder preheader(String text) {
            this.preheader = text == null ? "" : text;
            return this;
        }

        public Builder greeting(String text) {
            body.append("<p class=\"tx\" style=\"margin:0 0 16px;font-size:22px;line-height:30px;font-weight:700;color:").append(INK)
                    .append("\">").append(esc(text)).append("</p>");
            empty = false;
            return this;
        }

        /** Parágrafo; os trechos em {@code highlights} (nome do escritório, do cliente...) saem em negrito onde aparecerem. */
        public Builder paragraph(String text, String... highlights) {
            body.append("<p class=\"tx\" style=\"margin:0 0 16px;font-size:16px;line-height:26px;color:").append(INK).append("\">")
                    .append(highlights.length == 0 ? link(text) : rich(text, highlights)).append("</p>");
            empty = false;
            return this;
        }

        /** Frase de destaque logo depois do cumprimento: quem fez o quê, para bater o olho. */
        public Builder headline(String text, String... highlights) {
            body.append("<p class=\"tx\" style=\"margin:0 0 16px;font-size:19px;line-height:28px;font-weight:700;color:").append(INK).append("\">")
                    .append(highlights.length == 0 ? esc(text) : rich(text, highlights)).append("</p>");
            empty = false;
            return this;
        }

        /** Quadro curto de "rótulo: valor" (cliente, solicitação, prazo), para o escritório ver de que se trata sem ler a frase. */
        public Builder facts(List<Fact> facts) {
            body.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" class=\"fact\" style=\"margin:0 0 20px;")
                    .append("background:#F4F5FA;border-left:3px solid ").append(PRIMARY).append(";border-radius:6px\">");
            for (Fact fact : facts) {
                body.append("<tr><td class=\"mu\" width=\"132\" valign=\"top\" style=\"padding:10px 0 10px 16px;font-size:13px;line-height:22px;color:")
                        .append(MUTED).append("\">").append(esc(fact.label())).append("</td>")
                        .append("<td class=\"tx\" valign=\"top\" style=\"padding:10px 16px 10px 8px;font-size:16px;line-height:22px;font-weight:600;color:")
                        .append(INK).append("\">").append(esc(fact.value())).append("</td></tr>");
            }
            body.append("</table>");
            empty = false;
            return this;
        }

        /** Texto pequeno e discreto (explicações, como parar de receber). */
        public Builder muted(String text) {
            body.append("<p class=\"mu\" style=\"margin:0 0 12px;font-size:14px;line-height:22px;color:").append(MUTED).append("\">")
                    .append(link(text)).append("</p>");
            empty = false;
            return this;
        }

        /** Lista com marcador de quadradinho. */
        public Builder items(List<Item> items) {
            body.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:0 0 20px\">");
            for (Item item : items) {
                body.append("<tr><td class=\"row\" width=\"22\" valign=\"top\" style=\"padding:0;border-bottom:1px solid ").append(LINE)
                        .append("\"><span class=\"sq\" style=\"display:block;width:8px;height:8px;border-radius:2px;margin:14px 0 0;background:")
                        .append(PRIMARY).append("\"></span></td>")
                        .append("<td class=\"row tx\" style=\"padding:6px 0;font-size:16px;line-height:24px;color:").append(INK)
                        .append(";border-bottom:1px solid ").append(LINE).append("\">").append(esc(item.text()));
                if (item.note() != null) {
                    body.append(" <span class=\"mu\" style=\"color:").append(MUTED).append("\">").append(esc(item.note())).append("</span>");
                }
                if (item.alert() != null) {
                    body.append("<br><span class=\"al\" style=\"font-size:14px;color:").append(ALERT).append("\">").append(esc(item.alert()))
                            .append("</span>");
                }
                body.append("</td></tr>");
            }
            body.append("</table>");
            empty = false;
            return this;
        }

        /** Lista de passos já feitos (✓) e por fazer (○): o checklist do onboarding. */
        public Builder checklist(List<String> texts, List<Boolean> done) {
            body.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:0 0 20px\">");
            for (int i = 0; i < texts.size(); i++) {
                boolean ok = done.get(i);
                body.append("<tr><td class=\"row\" width=\"26\" valign=\"top\" style=\"padding:6px 0;font-size:16px;line-height:24px;border-bottom:1px solid ")
                        .append(LINE).append(";color:").append(ok ? GOOD : MUTED).append("\">").append(ok ? "&#10003;" : "&#9675;").append("</td>")
                        .append("<td class=\"row tx\" style=\"padding:6px 0;font-size:16px;line-height:24px;color:").append(INK)
                        .append(";border-bottom:1px solid ").append(LINE).append("\">").append(esc(texts.get(i))).append("</td></tr>");
            }
            body.append("</table>");
            empty = false;
            return this;
        }

        /** Etiqueta discreta (ex.: o prazo). */
        public Builder pill(String text) {
            body.append("<p style=\"margin:0 0 24px\"><span class=\"pill\" style=\"display:inline-block;padding:6px 12px;border-radius:999px;")
                    .append("background:").append(SOFT).append(";color:").append(PRIMARY)
                    .append(";font-size:14px;line-height:20px;font-weight:600\">").append(esc(text)).append("</span></p>");
            empty = false;
            return this;
        }

        /** O botão de ação, com o endereço por extenso logo abaixo (para quando o botão não abre). */
        public Builder button(String label, String url, String fallbackLead) {
            body.append("<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:8px 0 12px\"><tr>")
                    .append("<td class=\"btn\" bgcolor=\"").append(PRIMARY).append("\" style=\"border-radius:8px;background:").append(PRIMARY).append("\">")
                    .append("<a href=\"").append(esc(url)).append("\" style=\"display:inline-block;padding:15px 30px;font-family:").append(FONT)
                    .append(";font-size:16px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:8px\">")
                    .append(esc(label)).append("</a></td></tr></table>");
            if (fallbackLead != null) {
                body.append("<p class=\"mu\" style=\"margin:0 0 24px;font-size:13px;line-height:20px;color:").append(MUTED).append("\">")
                        .append(esc(fallbackLead)).append("<br><a class=\"lk\" href=\"").append(esc(url)).append("\" style=\"color:").append(PRIMARY)
                        .append(";word-break:break-all\">").append(esc(url)).append("</a></p>");
            }
            empty = false;
            return this;
        }

        public Builder signature(String name) {
            body.append("<p class=\"tx\" style=\"margin:8px 0 0;font-size:16px;line-height:24px;font-weight:600;color:").append(INK).append("\">")
                    .append(esc(name)).append("</p>");
            empty = false;
            return this;
        }

        /** Linhas pequenas fora do cartão, no rodapé. */
        public Builder footer(String line) {
            if (line != null && !line.isBlank()) {
                footer.add(line);
            }
            return this;
        }

        public String build(String title) {
            if (empty) {
                throw new IllegalStateException("e-mail sem conteudo");
            }
            StringBuilder h = new StringBuilder(4096);
            h.append("<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\">")
                    .append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">")
                    .append("<meta name=\"color-scheme\" content=\"light dark\"><meta name=\"supported-color-schemes\" content=\"light dark\">")
                    .append("<title>").append(esc(title)).append("</title><style>")
                    .append("@media (prefers-color-scheme:dark){.bg{background:#12131C!important}.card{background:#1C1E2B!important;border-color:#2C2F42!important}")
                    .append(".tx{color:#ECEDF5!important}.mu{color:#A6A9C0!important}.row{border-color:#2C2F42!important}")
                    .append(".pill{background:#26294A!important;color:#C3C9FF!important}.fact{background:#232639!important;border-left-color:#8E9AFF!important}.btn{background:#4F5DFF!important}.al{color:#FFB36B!important}")
                    .append(".te{color:#8E9AFF!important}.lk{color:#9FA8FF!important}.sq{background:#8E9AFF!important}}")
                    .append("@media (max-width:620px){.wrap{padding:16px 12px!important}.card{padding:24px 20px!important}}")
                    .append("</style></head>")
                    .append("<body class=\"bg\" style=\"margin:0;padding:0;background:").append(PAGE).append(";font-family:").append(FONT).append("\">")
                    .append("<div style=\"display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:").append(PAGE).append("\">")
                    .append(esc(preheader)).append("</div>")
                    .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" class=\"bg\" bgcolor=\"").append(PAGE)
                    .append("\"><tr><td align=\"center\" class=\"wrap\" style=\"padding:28px 12px\">")
                    .append("<table role=\"presentation\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" style=\"width:100%;max-width:600px\">");
            // cabeçalho: o escritório (e-mail ao cliente) ou a marca (e-mail ao escritório)
            h.append("<tr><td style=\"padding:0 4px 14px;font-size:16px;line-height:24px;font-weight:700\">");
            if (wordmark) {
                h.append(wordmarkHtml());
            } else {
                h.append("<span class=\"tx\" style=\"color:").append(INK).append("\">").append(esc(headerOffice)).append("</span>");
            }
            h.append("</td></tr>")
                    .append("<tr><td class=\"card\" style=\"background:#FFFFFF;border:1px solid ").append(LINE).append(";border-top:3px solid ").append(PRIMARY)
                    .append(";border-radius:12px;padding:32px\">").append(body).append("</td></tr>")
                    .append("<tr><td class=\"mu\" style=\"padding:18px 4px 0;font-size:12px;line-height:18px;color:").append(MUTED).append("\">");
            for (String line : footer) {
                h.append(link(line)).append("<br>");
            }
            h.append(via == null ? "" : link(via)).append(" ").append(wordmark ? "" : wordmarkHtml());
            h.append("</td></tr></table></td></tr></table></body></html>");
            return h.toString();
        }
    }

    private static String wordmarkHtml() {
        return "<span style=\"font-weight:800;letter-spacing:-0.02em\"><span class=\"te\" style=\"color:" + PRIMARY + "\">Te</span>"
                + "<span class=\"tx\" style=\"color:" + INK + "\">Mandei</span></span>";
    }

    // ------------------------------------------------------------------ do texto puro para o HTML (e-mails ao escritorio)

    /**
     * Apresenta um e-mail em texto puro como HTML, sem duplicar a redação: o primeiro parágrafo curto ("Olá, X!") vira o título, linhas
     * " - " viram lista, linhas " [x] " e " [ ] " viram o checklist, o primeiro endereço sozinho numa linha vira o botão e o que vem
     * depois dele fica pequeno e discreto, como rodapé.
     *
     * @param ctaLabel     texto do botão
     * @param fallbackLead frase que antecede o endereço por extenso, abaixo do botão
     * @param via          frase do rodapé
     */
    public static String fromText(String subject, String text, String ctaLabel, String fallbackLead, String via) {
        return new TextToHtml(paraEscritorio(via), text, ctaLabel, fallbackLead).converter().build(subject);
    }

    private static final class TextToHtml {
        private final Builder b;
        private final String text;
        private final String ctaLabel;
        private final String fallbackLead;
        private final StringBuilder para = new StringBuilder();
        private final List<Item> bullets = new ArrayList<>();
        private final List<String> markTexts = new ArrayList<>();
        private final List<Boolean> markDone = new ArrayList<>();
        private boolean anyContent;
        private boolean buttonDone;
        private boolean previewSet;

        TextToHtml(Builder b, String text, String ctaLabel, String fallbackLead) {
            this.b = b;
            this.text = text;
            this.ctaLabel = ctaLabel;
            this.fallbackLead = fallbackLead;
        }

        Builder converter() {
            for (String line : text.strip().split("\\R", -1)) {
                boolean bullet = line.startsWith(" - ");
                boolean mark = line.startsWith(" [x] ") || line.startsWith(" [ ] ");
                boolean url = URL.matcher(line.strip()).matches();
                if (!bullet) {
                    flushBullets();
                }
                if (!mark) {
                    flushMarks();
                }
                if (bullet) {
                    flushParagraph(false);
                    bullets.add(Item.of(line.substring(3).strip()));
                } else if (mark) {
                    flushParagraph(false);
                    markTexts.add(line.substring(5).strip());
                    markDone.add(line.startsWith(" [x] "));
                } else if (url) {
                    String lead = flushParagraph(true);
                    if (!buttonDone) {
                        if (lead != null && !lead.isEmpty()) {
                            b.paragraph(lead);
                        }
                        b.button(ctaLabel, line.strip(), fallbackLead);
                        buttonDone = true;
                    } else {
                        b.muted(line.strip());
                    }
                    anyContent = true;
                } else if (line.isBlank()) {
                    flushParagraph(false);
                } else {
                    if (para.length() > 0) {
                        para.append(' ');
                    }
                    para.append(line.strip());
                }
            }
            flushParagraph(false);
            flushBullets();
            flushMarks();
            return b;
        }

        /** @param beforeUrl se o próximo é o endereço: a frase que o apresenta é devolvida (sem emitir) para ficar junto do botão */
        private String flushParagraph(boolean beforeUrl) {
            String p = para.toString().strip();
            para.setLength(0);
            if (p.isEmpty()) {
                return null;
            }
            if (!anyContent && p.length() <= 60 && p.matches("(?s)(Olá|Bom dia|Boa tarde|Boa noite).*")) {
                b.greeting(p);
            } else if (beforeUrl && !buttonDone) {
                anyContent = true;
                // "Abra o painel:" curto some (o botão já diz isso); a frase longa perde só os dois pontos
                String lead = p.endsWith(":") ? (p.length() <= 32 ? "" : p.substring(0, p.length() - 1) + ".") : p;
                preview(lead.isEmpty() ? p : lead);
                return lead;
            } else if (buttonDone) {
                b.muted(p);
            } else {
                preview(p);
                b.paragraph(p);
            }
            anyContent = true;
            return null;
        }

        /** O texto de prévia da caixa de entrada é a primeira frase do corpo (depois do cumprimento). */
        private void preview(String p) {
            if (!previewSet) {
                previewSet = true;
                String clean = p.replaceAll(":$", "").strip();
                b.preheader(clean.length() <= 110 ? clean : clean.substring(0, 109) + "…");
            }
        }

        private void flushBullets() {
            if (!bullets.isEmpty()) {
                b.items(new ArrayList<>(bullets));
                bullets.clear();
            }
        }

        private void flushMarks() {
            if (!markTexts.isEmpty()) {
                b.checklist(new ArrayList<>(markTexts), new ArrayList<>(markDone));
                markTexts.clear();
                markDone.clear();
            }
        }
    }

    // ------------------------------------------------------------------ escape e links

    /** Escapa o texto para HTML (corpo e atributos). */
    public static String esc(String value) {
        if (value == null) {
            return "";
        }
        StringBuilder out = new StringBuilder(value.length() + 16);
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '&' -> out.append("&amp;");
                case '<' -> out.append("&lt;");
                case '>' -> out.append("&gt;");
                case '"' -> out.append("&quot;");
                case '\'' -> out.append("&#39;");
                default -> out.append(c);
            }
        }
        return out.toString();
    }


    /**
     * Escapa o texto e põe em negrito os trechos dados. Os trechos viram marcadores antes de qualquer troca, para um não cair dentro do
     * outro (ex.: "Pão" dentro de "Padaria Pão Quente"); os mais longos têm prioridade.
     */
    private static String rich(String text, String[] marks) {
        String s = esc(text);
        List<String> sorted = new ArrayList<>();
        for (String mark : marks) {
            String escaped = mark == null || mark.isBlank() ? null : esc(mark);
            if (escaped != null && !sorted.contains(escaped)) {
                sorted.add(escaped);
            }
        }
        sorted.sort((a, b) -> Integer.compare(b.length(), a.length()));
        List<String> found = new ArrayList<>();
        for (String mark : sorted) {
            if (s.contains(mark)) {
                s = s.replace(mark, PLACEHOLDER + found.size() + PLACEHOLDER);
                found.add(mark);
            }
        }
        for (int i = 0; i < found.size(); i++) {
            s = s.replace(PLACEHOLDER + i + PLACEHOLDER, "<strong>" + found.get(i) + "</strong>");
        }
        return s;
    }

    /** Escapa o texto e transforma endereços http(s) em links (sem os pontos e vírgulas do fim da frase). */
    private static String link(String text) {
        if (text == null) {
            return "";
        }
        StringBuilder out = new StringBuilder();
        Matcher m = URL_OR_EMAIL.matcher(text);
        int last = 0;
        while (m.find()) {
            String found = m.group();
            boolean email = m.group(2) != null; // endereco de e-mail vira mailto:
            String tail = "";
            while (!found.isEmpty() && ".,;:!?)".indexOf(found.charAt(found.length() - 1)) >= 0) {
                tail = found.charAt(found.length() - 1) + tail;
                found = found.substring(0, found.length() - 1);
            }
            out.append(esc(text.substring(last, m.start())))
                    .append("<a class=\"lk\" href=\"").append(email ? "mailto:" : "").append(esc(found)).append("\" style=\"color:").append(PRIMARY)
                    .append(";word-break:break-all\">").append(esc(found)).append("</a>").append(esc(tail));
            last = m.end();
        }
        out.append(esc(text.substring(last)));
        return out.toString();
    }
}
