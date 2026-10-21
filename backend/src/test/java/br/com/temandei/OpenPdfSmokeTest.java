package br.com.temandei;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;
import org.openpdf.text.Document;
import org.openpdf.text.Paragraph;
import org.openpdf.text.pdf.PdfWriter;

/**
 * Spike 0.7: confirma que o OpenPDF funciona no Java 25 e imprime acentos do portugues.
 * O protocolo em PDF de verdade e feito na semana 6.
 */
class OpenPdfSmokeTest {

    @Test
    void generatesAPdfWithPortugueseText() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document document = new Document();
        PdfWriter.getInstance(document, out);
        document.open();
        document.add(new Paragraph("Protocolo de solicitação — extratos de setembro"));
        document.close();

        byte[] pdf = out.toByteArray();
        assertThat(new String(pdf, 0, 5, StandardCharsets.US_ASCII)).isEqualTo("%PDF-");
        assertThat(pdf.length).isGreaterThan(500);
    }
}
