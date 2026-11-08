package br.com.temandei.requests.internal;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.nio.charset.CharsetEncoder;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.openpdf.text.Document;
import org.openpdf.text.DocumentException;
import org.openpdf.text.Element;
import org.openpdf.text.Font;
import org.openpdf.text.FontFactory;
import org.openpdf.text.HeaderFooter;
import org.openpdf.text.Image;
import org.openpdf.text.PageSize;
import org.openpdf.text.Paragraph;
import org.openpdf.text.Phrase;
import org.openpdf.text.Rectangle;
import org.openpdf.text.pdf.PdfPCell;
import org.openpdf.text.pdf.PdfPTable;
import org.openpdf.text.pdf.PdfWriter;

import org.springframework.stereotype.Component;

/**
 * Protocolo da solicitacao em PDF: o que foi pedido, quando, quantos lembretes foram enviados, o que chegou (com tamanho e hash
 * de cada arquivo) e o que ficou pendente, mais a linha do tempo completa da trilha de eventos. E o documento que o escritorio
 * guarda mesmo depois de os arquivos serem apagados pela retencao. Respostas de itens sensiveis nao sao impressas.
 */
@Component
class ProtocolPdf {

    record Data(String officeName, byte[] logo, RequestStore.RequestRow request, RetentionStore.Lifecycle lifecycle,
                List<RequestStore.ItemRow> items, List<RequestStore.ProtocolFile> files,
                List<ReminderStore.ReminderRow> reminders, List<RequestStore.EventRow> events, Map<UUID, String> userNames,
                ZoneId zone, Instant generatedAt) {
    }

    private static final Font TITLE = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 18);
    private static final Font H2 = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 12, new Color(0x1F, 0x2A, 0x5A));
    private static final Font BODY = FontFactory.getFont(FontFactory.HELVETICA, 9);
    private static final Font BOLD = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9);
    private static final Font MUTED = FontFactory.getFont(FontFactory.HELVETICA, 8, new Color(0x55, 0x58, 0x70));
    private static final Color HEAD_BG = new Color(0xE8, 0xEB, 0xF5);
    private static final Color LINE = new Color(0xC9, 0xCD, 0xDD);
    private static final Charset WIN_ANSI = Charset.forName("windows-1252");

    private static final Map<String, String> EVENTS = Map.ofEntries(
            Map.entry("CRIADA", "Solicitação criada"),
            Map.entry("SOLICITACAO_VISUALIZADA", "Solicitação aberta pelo escritório"),
            Map.entry("LINK_RENOVADO", "Novo link gerado"),
            Map.entry("LINK_REVOGADO", "Link revogado"),
            Map.entry("ARQUIVO_ENVIADO", "Arquivo enviado"),
            Map.entry("ARQUIVO_REJEITADO", "Arquivo recusado"),
            Map.entry("ARQUIVO_REMOVIDO", "Arquivo removido pelo cliente"),
            Map.entry("RESPOSTA_ENVIADA", "Resposta enviada"),
            Map.entry("ITEM_NAO_SE_APLICA", "Item marcado como não se aplica"),
            Map.entry("SOLICITACAO_COMPLETA", "Cliente terminou de enviar"),
            Map.entry("ITEM_ACEITO", "Item aceito"),
            Map.entry("ITENS_ACEITOS", "Itens aceitos"),
            Map.entry("ITEM_REABERTO", "Aceite desfeito"),
            Map.entry("CORRECAO_PEDIDA", "Correção pedida"),
            Map.entry("CONCLUIDA", "Solicitação concluída"),
            Map.entry("ENCERRADA", "Solicitação encerrada pelo escritório"),
            Map.entry("REABERTA", "Solicitação reaberta"),
            Map.entry("PRAZO_ALTERADO", "Prazo alterado"),
            Map.entry("ARQUIVO_BAIXADO", "Arquivo baixado"),
            Map.entry("ARQUIVO_VISUALIZADO", "Arquivo visualizado"),
            Map.entry("ITEM_SOLICITADO", "Opcional solicitado ao cliente"),
            Map.entry("ITEM_TORNADO_OBRIGATORIO", "Item passou a ser obrigatório"),
            Map.entry("AVISO_ENVIADO", "Aviso enviado ao cliente"),
            Map.entry("LEMBRETE_ENVIADO", "Lembrete automático enviado"),
            Map.entry("LEMBRETES_PAUSADOS", "Lembretes automáticos pausados"),
            Map.entry("LEMBRETES_RETOMADOS", "Lembretes automáticos retomados"),
            Map.entry("EMAIL_DEVOLVIDO", "O e-mail do cliente devolveu"),
            Map.entry("RECLAMACAO_RECEBIDA", "O cliente marcou como spam"),
            Map.entry("ZIP_BAIXADO", "ZIP dos arquivos baixado"),
            Map.entry("PROTOCOLO_BAIXADO", "Protocolo em PDF baixado"),
            Map.entry("AVISO_RETENCAO_ENVIADO", "Aviso de exclusão dos arquivos enviado"),
            Map.entry("ARQUIVOS_APAGADOS", "Arquivos apagados pela retenção"));

    byte[] render(Data d) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document document = new Document(PageSize.A4, 40, 40, 44, 50);
        try {
            PdfWriter.getInstance(document, out);
            HeaderFooter footer = new HeaderFooter(new Phrase("Protocolo gerado em " + RequestExport.when(d.generatedAt(), d.zone())
                    + " · página ", MUTED), true);
            footer.setBorder(Rectangle.NO_BORDER);
            footer.setAlignment(Element.ALIGN_CENTER);
            document.setFooter(footer);
            document.open();
            header(document, d);
            summary(document, d);
            items(document, d);
            reminders(document, d);
            timeline(document, d);
        } catch (DocumentException e) {
            throw new IllegalStateException("Nao foi possivel montar o protocolo", e);
        } finally {
            document.close();
        }
        return out.toByteArray();
    }

    // ----------------------------------------------------------------------------------------- secoes

    private void header(Document document, Data d) throws DocumentException {
        PdfPTable table = new PdfPTable(new float[] {1f, 4f});
        table.setWidthPercentage(100);
        PdfPCell logo = new PdfPCell();
        logo.setBorder(Rectangle.NO_BORDER);
        if (d.logo() != null) {
            try {
                Image image = Image.getInstance(d.logo());
                image.scaleToFit(80, 60);
                logo.addElement(image);
            } catch (Exception ignored) {
                // logo ilegivel: o protocolo sai sem ele
            }
        }
        table.addCell(logo);
        PdfPCell title = new PdfPCell();
        title.setBorder(Rectangle.NO_BORDER);
        title.addElement(new Paragraph("Protocolo de solicitação", TITLE));
        title.addElement(new Paragraph(latin(d.officeName()), BODY));
        table.addCell(title);
        document.add(table);
        document.add(new Paragraph(" ", BODY));
    }

    private void summary(Document document, Data d) throws DocumentException {
        document.add(new Paragraph("Solicitação", H2));
        PdfPTable table = keyValue();
        RequestStore.RequestRow r = d.request();
        row(table, "Título", r.titulo());
        row(table, "Cliente", r.clienteNome());
        row(table, "Contato", r.contatoNome());
        row(table, "Criada em", RequestExport.when(r.criadoEm(), d.zone()));
        row(table, "Prazo", RequestExport.day(r.prazo()));
        row(table, "Situação", statusLabel(r.status()));
        row(table, "Cliente terminou em", RequestExport.when(r.completaEm(), d.zone()));
        row(table, "Concluída em", RequestExport.when(d.lifecycle().concluidaEm(), d.zone()));
        long required = d.items().stream().filter(RequestStore.ItemRow::obrigatorio).count();
        long done = d.items().stream().filter(RequestStore.ItemRow::obrigatorio).filter(ProtocolPdf::isDone).count();
        row(table, "Itens obrigatórios", done + " de " + required + " prontos");
        if (d.lifecycle().arquivosApagadosEm() != null) {
            row(table, "Arquivos", "apagados em " + RequestExport.when(d.lifecycle().arquivosApagadosEm(), d.zone()) + " (retenção)");
        } else if (d.lifecycle().apagarEm() != null) {
            row(table, "Arquivos", "serão apagados em " + RequestExport.when(d.lifecycle().apagarEm(), d.zone()));
        }
        document.add(table);
    }

    private void items(Document document, Data d) throws DocumentException {
        document.add(spacer());
        document.add(new Paragraph("Itens pedidos e o que chegou", H2));
        PdfPTable table = new PdfPTable(new float[] {0.5f, 3f, 1.4f, 4.6f});
        table.setWidthPercentage(100);
        table.setHeaderRows(1);
        head(table, "#", "Item", "Situação", "O que chegou");
        Map<UUID, List<RequestStore.ProtocolFile>> byItem = new java.util.LinkedHashMap<>();
        d.files().forEach(f -> byItem.computeIfAbsent(f.itemId(), k -> new java.util.ArrayList<>()).add(f));
        for (RequestStore.ItemRow item : d.items()) {
            StringBuilder text = new StringBuilder();
            List<RequestStore.ProtocolFile> files = byItem.getOrDefault(item.id(), List.of());
            for (RequestStore.ProtocolFile f : files) {
                text.append("• ").append(latin(f.nome())).append(" (").append(size(f.tamanho())).append(", SHA-256 ")
                        .append(f.sha256() == null ? "—" : f.sha256().substring(0, Math.min(16, f.sha256().length())))
                        .append("…)");
                if (f.duplicadoDe() != null) {
                    text.append(" — repetido");
                }
                if (f.apagadoEm() != null) {
                    text.append(" — apagado em ").append(RequestExport.when(f.apagadoEm(), d.zone()));
                }
                text.append('\n');
            }
            String answer = RequestExport.answerOf(item);
            if (answer != null) {
                text.append(item.sensivel() ? "Resposta enviada (dado sensível, não impresso)" : "Resposta: " + latin(answer)).append('\n');
            }
            if (item.motivoCorrecao() != null && item.status().equals("CORRECAO_PEDIDA")) {
                text.append("Correção pedida: ").append(latin(item.motivoCorrecao())).append('\n');
            }
            if (text.isEmpty()) {
                text.append("— nada recebido");
            }
            table.addCell(cell(String.valueOf(item.ordem())));
            table.addCell(cell(latin(item.titulo()) + (item.obrigatorio() ? "" : " (opcional)")));
            table.addCell(cell(itemLabel(item.status())));
            table.addCell(cell(text.toString().stripTrailing()));
        }
        document.add(table);
        long pending = d.items().stream().filter(RequestStore.ItemRow::obrigatorio).filter(i -> !ProtocolPdf.isDone(i)).count();
        document.add(new Paragraph(pending == 0 ? "Nenhum item obrigatório pendente." : pending + " item(ns) obrigatório(s) pendente(s) na data de emissão.",
                pending == 0 ? MUTED : BOLD));
    }

    private void reminders(Document document, Data d) throws DocumentException {
        document.add(spacer());
        document.add(new Paragraph("Lembretes automáticos", H2));
        long sent = d.reminders().stream().filter(r -> r.status().equals("ENVIADO")).count();
        document.add(new Paragraph(sent + " lembrete(s) enviado(s) por e-mail.", BODY));
        if (d.reminders().isEmpty()) {
            return;
        }
        PdfPTable table = new PdfPTable(new float[] {0.5f, 2.5f, 1.5f, 3f});
        table.setWidthPercentage(100);
        head(table, "#", "Previsto para", "Situação", "Observação");
        for (ReminderStore.ReminderRow r : d.reminders()) {
            table.addCell(cell(String.valueOf(r.ordem())));
            table.addCell(cell(RequestExport.when(r.programadoPara(), d.zone())));
            table.addCell(cell(reminderLabel(r.status())));
            table.addCell(cell(r.motivo() == null ? (r.enviadoEm() == null ? "" : "enviado em " + RequestExport.when(r.enviadoEm(), d.zone()))
                    : r.motivo().toLowerCase().replace('_', ' ')));
        }
        document.add(table);
    }

    private void timeline(Document document, Data d) throws DocumentException {
        document.add(spacer());
        document.add(new Paragraph("Linha do tempo", H2));
        PdfPTable table = new PdfPTable(new float[] {2.2f, 4f, 3f});
        table.setWidthPercentage(100);
        table.setHeaderRows(1);
        head(table, "Quando", "O que aconteceu", "Quem");
        for (RequestStore.EventRow e : d.events()) {
            table.addCell(cell(RequestExport.when(e.criadoEm(), d.zone())));
            table.addCell(cell(EVENTS.getOrDefault(e.tipo(), e.tipo())));
            table.addCell(cell(actor(e.ator(), d.userNames())));
        }
        document.add(table);
        document.add(new Paragraph(d.events().size() + " evento(s) registrados. A trilha é só de inclusão: nenhum registro é alterado nem apagado.", MUTED));
    }

    // ----------------------------------------------------------------------------------------- apoio

    private static String actor(String actor, Map<UUID, String> names) {
        if (actor == null) {
            return "—";
        }
        if (actor.equals("CLIENTE")) {
            return "Cliente";
        }
        if (actor.equals("SISTEMA")) {
            return "Sistema";
        }
        if (actor.startsWith("USUARIO:")) {
            try {
                String name = names.get(UUID.fromString(actor.substring("USUARIO:".length())));
                return name == null ? "Escritório" : latin(name);
            } catch (IllegalArgumentException e) {
                return "Escritório";
            }
        }
        return latin(actor);
    }

    private static String statusLabel(String status) {
        return switch (status) {
            case "ABERTA" -> "Aberta";
            case "PARCIAL" -> "Em andamento";
            case "COMPLETA" -> "Tudo enviado, aguardando conferência";
            case "CONCLUIDA" -> "Concluída";
            case "ENCERRADA" -> "Encerrada sem conclusão";
            default -> status;
        };
    }

    private static String itemLabel(String status) {
        return switch (status) {
            case "PENDENTE" -> "Pendente";
            case "ENVIADO" -> "Enviado";
            case "ACEITO" -> "Aceito";
            case "CORRECAO_PEDIDA" -> "Correção pedida";
            case "NAO_SE_APLICA" -> "Não se aplica";
            default -> status;
        };
    }

    private static String reminderLabel(String status) {
        return switch (status) {
            case "PENDENTE" -> "Agendado";
            case "ENVIADO" -> "Enviado";
            case "CANCELADO" -> "Cancelado";
            case "PULADO" -> "Pulado";
            case "FALHOU" -> "Falhou";
            default -> status;
        };
    }

    private static String size(long bytes) {
        if (bytes < 1024) {
            return bytes + " B";
        }
        if (bytes < 1024 * 1024) {
            return String.format("%.0f KB", bytes / 1024.0);
        }
        return String.format("%.1f MB", bytes / 1024.0 / 1024.0);
    }

    private static boolean isDone(RequestStore.ItemRow item) {
        return StateMachines.DONE.contains(StateMachines.ItemStatus.valueOf(item.status()));
    }

    private static Paragraph spacer() {
        return new Paragraph(" ", BODY);
    }

    private static PdfPTable keyValue() {
        PdfPTable table = new PdfPTable(new float[] {2f, 6f});
        table.setWidthPercentage(100);
        return table;
    }

    private static void row(PdfPTable table, String key, String value) {
        PdfPCell k = cell(key);
        k.setPhrase(new Phrase(key, BOLD));
        table.addCell(k);
        table.addCell(cell(latin(value)));
    }

    private static void head(PdfPTable table, String... titles) {
        for (String title : titles) {
            PdfPCell cell = new PdfPCell(new Phrase(title, BOLD));
            cell.setBackgroundColor(HEAD_BG);
            cell.setBorderColor(LINE);
            cell.setPadding(4);
            table.addCell(cell);
        }
    }

    private static PdfPCell cell(String text) {
        PdfPCell cell = new PdfPCell(new Phrase(text == null ? "" : text, BODY));
        cell.setBorderColor(LINE);
        cell.setPadding(4);
        return cell;
    }

    /** A fonte padrao do PDF e a Helvetica (WinAnsi): o que ela nao desenha vira "?" em vez de quebrar o documento. */
    static String latin(String text) {
        if (text == null) {
            return "";
        }
        CharsetEncoder encoder = WIN_ANSI.newEncoder();
        StringBuilder out = new StringBuilder(text.length());
        text.codePoints().forEach(cp -> {
            if (cp == '\n' || cp == '\t' || (cp >= 32 && cp < 0x10000 && encoder.canEncode((char) cp))) {
                out.append((char) cp);
            } else {
                out.append('?');
            }
        });
        return out.toString();
    }
}
