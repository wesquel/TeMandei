package br.com.temandei.support;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.zip.CRC32;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;

import org.openpdf.text.Document;
import org.openpdf.text.Paragraph;
import org.openpdf.text.pdf.PdfAction;
import org.openpdf.text.pdf.PdfFileSpecification;
import org.openpdf.text.pdf.PdfWriter;

/** Arquivos de verdade (e de mentira perigosa) para os testes de upload e de inspecao. */
public final class TestFiles {

    private TestFiles() {
    }

    // ----------------------------------------------------------------------------- PDF

    /** PDF valido e unico por {@code seed} (para nao cair na regra de arquivo repetido). */
    public static byte[] pdf(String seed) {
        return buildPdf(seed, null, null);
    }

    public static byte[] pdfWithJavaScript() {
        return buildPdf("js", writer -> writer.addJavaScript("app.alert('oi');", false), null);
    }

    public static byte[] pdfWithAttachment() {
        return buildPdf("anexo", writer -> {
            try {
                writer.addFileAttachment("anexo", PdfFileSpecification.fileEmbedded(writer, null, "anexo.exe",
                        "MZ".getBytes(StandardCharsets.US_ASCII)));
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }, null);
    }

    public static byte[] pdfWithLaunchAction() {
        return buildPdf("launch", writer -> writer.setOpenAction(new PdfAction("calc.exe", "", "open", "")), null);
    }

    public static byte[] pdfWithPassword() {
        return buildPdf("senha", null, writer -> writer.setEncryption("123".getBytes(StandardCharsets.US_ASCII),
                "dono".getBytes(StandardCharsets.US_ASCII), PdfWriter.ALLOW_PRINTING, PdfWriter.STANDARD_ENCRYPTION_128));
    }

    private interface WriterStep {
        void apply(PdfWriter writer);
    }

    private static byte[] buildPdf(String seed, WriterStep afterOpen, WriterStep beforeOpen) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document document = new Document();
        PdfWriter writer = PdfWriter.getInstance(document, out);
        if (beforeOpen != null) {
            beforeOpen.apply(writer);
        }
        document.open();
        if (afterOpen != null) {
            afterOpen.apply(writer);
        }
        document.add(new Paragraph("Documento de teste " + seed));
        document.close();
        return out.toByteArray();
    }

    // --------------------------------------------------------------------------- imagem

    public static BufferedImage twoColorImage(int width, int height) {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        g.setColor(Color.RED);
        g.fillRect(0, 0, width / 2, height);
        g.setColor(Color.BLUE);
        g.fillRect(width / 2, 0, width - width / 2, height);
        g.dispose();
        return image;
    }

    public static byte[] png(int width, int height) {
        return encode(twoColorImage(width, height), "png");
    }

    public static byte[] jpeg(int width, int height) {
        return encode(twoColorImage(width, height), "jpeg");
    }

    private static byte[] encode(BufferedImage image, String format) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            ImageIO.write(image, format, out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    /** JPEG com um bloco EXIF (orientacao e um campo de GPS ficticio) logo depois do SOI. */
    public static byte[] jpegWithExif(int width, int height, int orientation) {
        byte[] jpeg = jpeg(width, height);
        byte[] tiff = exifTiff(orientation);
        ByteBuffer app1 = ByteBuffer.allocate(2 + 2 + 6 + tiff.length);
        app1.put((byte) 0xFF).put((byte) 0xE1).putShort((short) (2 + 6 + tiff.length));
        app1.put("Exif\0\0".getBytes(StandardCharsets.US_ASCII)).put(tiff);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, 2);
        out.writeBytes(app1.array());
        out.write(jpeg, 2, jpeg.length - 2);
        return out.toByteArray();
    }

    /** TIFF little-endian com duas entradas: Orientation (0x0112) e ImageDescription com a marca "GPS-SECRETO". */
    private static byte[] exifTiff(int orientation) {
        byte[] text = "GPS-SECRETO\0".getBytes(StandardCharsets.US_ASCII);
        int entries = 2;
        int dataOffset = 8 + 2 + entries * 12 + 4;
        ByteBuffer b = ByteBuffer.allocate(dataOffset + text.length).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        b.put((byte) 'I').put((byte) 'I').putShort((short) 42).putInt(8);
        b.putShort((short) entries);
        b.putShort((short) 0x010E).putShort((short) 2).putInt(text.length).putInt(dataOffset);
        b.putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) orientation).putShort((short) 0);
        b.putInt(0);
        b.put(text);
        return b.array();
    }

    /** Acrescenta lixo (um "executavel") depois do fim da imagem: continua abrindo, mas carrega carga escondida. */
    public static byte[] withTrailingPayload(byte[] image) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(image);
        out.writeBytes("MZ-CARGA-ESCONDIDA-NAO-DEVE-SOBREVIVER".getBytes(StandardCharsets.US_ASCII));
        return out.toByteArray();
    }

    /** PNG cujo cabecalho declara {@code width}x{@code height} (sem dados): para provar a recusa de imagens gigantes. */
    public static byte[] pngClaiming(int width, int height) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(new byte[] {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A});
        ByteBuffer ihdr = ByteBuffer.allocate(13).putInt(width).putInt(height).put((byte) 8).put((byte) 2)
                .put((byte) 0).put((byte) 0).put((byte) 0);
        chunk(out, "IHDR", ihdr.array());
        chunk(out, "IEND", new byte[0]);
        return out.toByteArray();
    }

    private static void chunk(ByteArrayOutputStream out, String type, byte[] data) {
        byte[] name = type.getBytes(StandardCharsets.US_ASCII);
        CRC32 crc = new CRC32();
        crc.update(name);
        crc.update(data);
        out.writeBytes(ByteBuffer.allocate(4).putInt(data.length).array());
        out.writeBytes(name);
        out.writeBytes(data);
        out.writeBytes(ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
    }

    /** Assinatura de um HEIC (caixa ftyp com a marca heic) seguida de bytes quaisquer. */
    public static byte[] heic() {
        ByteBuffer b = ByteBuffer.allocate(64);
        b.putInt(24).put("ftyp".getBytes(StandardCharsets.US_ASCII)).put("heic".getBytes(StandardCharsets.US_ASCII));
        return b.array();
    }

    // ----------------------------------------------------------------------------- XLSX

    public static byte[] xlsx() {
        return zip(new Part("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"/>"),
                new Part("xl/workbook.xml", "<workbook/>"), new Part("xl/worksheets/sheet1.xml", "<worksheet/>"));
    }

    public static byte[] xlsxWithMacro() {
        return zip(new Part("[Content_Types].xml", "<Types/>"), new Part("xl/workbook.xml", "<workbook/>"),
                new Part("xl/vbaProject.bin", "macro"));
    }

    public static byte[] xlsxMacroEnabledContentType() {
        return zip(new Part("[Content_Types].xml", "<Types><Override ContentType=\"application/vnd.ms-excel.sheet.macroEnabled.main+xml\"/></Types>"),
                new Part("xl/workbook.xml", "<workbook/>"));
    }

    public static byte[] xlsxWithoutWorkbook() {
        return zip(new Part("[Content_Types].xml", "<Types/>"), new Part("documento.txt", "oi"));
    }

    public static byte[] zipWithTraversal() {
        return zip(new Part("[Content_Types].xml", "<Types/>"), new Part("xl/workbook.xml", "<workbook/>"),
                new Part("../../fora.txt", "x"));
    }

    /** Um ZIP pequeno que descompacta para centenas de megabytes de zeros. */
    public static byte[] zipBomb() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            zip.setLevel(Deflater.BEST_COMPRESSION);
            zip.putNextEntry(new ZipEntry("[Content_Types].xml"));
            zip.write("<Types/>".getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
            zip.putNextEntry(new ZipEntry("xl/workbook.xml"));
            zip.write("<workbook/>".getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
            zip.putNextEntry(new ZipEntry("xl/worksheets/sheet1.xml"));
            byte[] zeros = new byte[1024 * 1024];
            for (int i = 0; i < 220; i++) {
                zip.write(zeros);
            }
            zip.closeEntry();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    /** Cabecalho de arquivo antigo do Office (OLE): e como o Excel guarda uma planilha com senha. */
    public static byte[] oleCompound() {
        byte[] data = new byte[512];
        byte[] magic = {(byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0, (byte) 0xA1, (byte) 0xB1, 0x1A, (byte) 0xE1};
        System.arraycopy(magic, 0, data, 0, magic.length);
        return data;
    }

    private record Part(String name, String content) {
    }

    private static byte[] zip(Part... parts) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            for (Part part : parts) {
                zip.putNextEntry(new ZipEntry(part.name()));
                zip.write(part.content().getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    // ----------------------------------------------------------------------------- texto

    public static byte[] text(String content) {
        return content.getBytes(StandardCharsets.UTF_8);
    }
}
