package br.com.temandei.files.internal;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/**
 * XLSX e um ZIP. Recusa macros (vbaProject.bin, planilhas de macro, tipo "macroEnabled"), objetos embutidos e
 * zip bombs (quantidade de entradas, tamanho descompactado e razao de compressao, medidos de verdade ao descompactar,
 * sem confiar nos tamanhos declarados no cabecalho).
 */
final class XlsxCheck {

    static final int MAX_ENTRIES = 2_000;
    static final long MAX_ENTRY_BYTES = 150L * 1024 * 1024;
    static final long MAX_TOTAL_BYTES = 300L * 1024 * 1024;
    static final long MAX_RATIO = 100;

    private static final String BOMB_MESSAGE = "Esta planilha fica grande demais depois de aberta. Envie uma versão menor.";

    private XlsxCheck() {
    }

    static void verify(byte[] content) throws Rejection {
        if (ContentKind.isOle(content)) {
            throw new Rejection("XLSX_COM_SENHA", "Esta planilha está protegida por senha ou está no formato antigo (.xls). "
                    + "Salve como .xlsx comum, sem senha, e envie de novo.");
        }
        Set<String> names = new HashSet<>();
        boolean macroContentType = false;
        long total = 0;
        int entries = 0;
        byte[] buffer = new byte[64 * 1024];
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(content), StandardCharsets.UTF_8)) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (++entries > MAX_ENTRIES) {
                    throw new Rejection("XLSX_ZIP_BOMB", BOMB_MESSAGE);
                }
                String name = entry.getName().replace('\\', '/');
                String lower = name.toLowerCase(Locale.ROOT);
                if (name.startsWith("/") || name.contains("../")) {
                    throw new Rejection("XLSX_INVALIDO", "Esta planilha tem uma estrutura inválida.");
                }
                if (lower.contains("vbaproject") || lower.startsWith("xl/macrosheets/") || lower.startsWith("xl/embeddings/")
                        || lower.endsWith("/vbadata.xml")) {
                    throw macros();
                }
                names.add(name);
                boolean readContentTypes = name.equals("[Content_Types].xml");
                StringBuilder contentTypes = readContentTypes ? new StringBuilder() : null;
                long entryBytes = 0;
                int read;
                while ((read = zip.read(buffer)) != -1) {
                    entryBytes += read;
                    total += read;
                    if (entryBytes > MAX_ENTRY_BYTES || total > MAX_TOTAL_BYTES
                            || (total > 5L * 1024 * 1024 && total / Math.max(1, content.length) > MAX_RATIO)) {
                        throw new Rejection("XLSX_ZIP_BOMB", BOMB_MESSAGE);
                    }
                    if (contentTypes != null && contentTypes.length() < 1_000_000) {
                        contentTypes.append(new String(buffer, 0, read, StandardCharsets.UTF_8));
                    }
                }
                if (contentTypes != null && contentTypes.toString().toLowerCase(Locale.ROOT).contains("macroenabled")) {
                    macroContentType = true;
                }
            }
        } catch (ZipException e) {
            throw new Rejection("XLSX_INVALIDO", "Não conseguimos abrir esta planilha. Ela pode estar danificada.");
        } catch (IOException e) {
            throw new Rejection("XLSX_INVALIDO", "Não conseguimos abrir esta planilha. Ela pode estar danificada.");
        }
        if (macroContentType) {
            throw macros();
        }
        if (!names.contains("[Content_Types].xml") || !names.contains("xl/workbook.xml")) {
            throw new Rejection("XLSX_INVALIDO", "Este arquivo não parece uma planilha do Excel (.xlsx).");
        }
    }

    private static Rejection macros() {
        return new Rejection("XLSX_COM_MACRO", "Planilhas com macros não são aceitas. Salve como .xlsx comum, sem macros, "
                + "e envie de novo.");
    }
}
