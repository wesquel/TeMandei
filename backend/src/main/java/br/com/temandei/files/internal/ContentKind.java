package br.com.temandei.files.internal;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * Tipos aceitos e a conferencia pelos primeiros bytes (magic bytes). A extensao diz o que o cliente acha que enviou;
 * so vale se o conteudo bater.
 */
enum ContentKind {
    PDF("PDF"), JPEG("JPG"), PNG("PNG"), HEIC("HEIC"), XLSX("XLSX"), CSV("CSV"), XML("XML"), OFX("OFX");

    private static final Set<String> HEIC_BRANDS = Set.of("heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1");

    private final String label;

    ContentKind(String label) {
        this.label = label;
    }

    String label() {
        return label;
    }

    static Optional<ContentKind> ofExtension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        if (dot < 0) {
            return Optional.empty();
        }
        return switch (fileName.substring(dot + 1).toLowerCase(Locale.ROOT)) {
            case "pdf" -> Optional.of(PDF);
            case "jpg", "jpeg" -> Optional.of(JPEG);
            case "png" -> Optional.of(PNG);
            case "heic" -> Optional.of(HEIC);
            case "xlsx" -> Optional.of(XLSX);
            case "csv" -> Optional.of(CSV);
            case "xml" -> Optional.of(XML);
            case "ofx" -> Optional.of(OFX);
            default -> Optional.empty();
        };
    }

    /** Os primeiros bytes combinam com este tipo? Formatos de texto (CSV, XML, OFX) sao conferidos a parte. */
    boolean matchesSignature(byte[] b) {
        return switch (this) {
            case PDF -> indexOf(b, "%PDF-".getBytes(StandardCharsets.US_ASCII), 1024) >= 0;
            case JPEG -> b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF;
            case PNG -> startsWith(b, new int[] {0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A});
            case HEIC -> b.length > 12 && new String(b, 4, 4, StandardCharsets.US_ASCII).equals("ftyp")
                    && HEIC_BRANDS.contains(new String(b, 8, 4, StandardCharsets.US_ASCII).toLowerCase(Locale.ROOT));
            case XLSX -> startsWith(b, new int[] {0x50, 0x4B, 0x03, 0x04}) || isOle(b);
            case CSV, XML, OFX -> true;
        };
    }

    /** Arquivo antigo do Office (OLE): .xls, ou .xlsx protegido por senha. */
    static boolean isOle(byte[] b) {
        return startsWith(b, new int[] {0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1});
    }

    private static boolean startsWith(byte[] b, int[] prefix) {
        if (b.length < prefix.length) {
            return false;
        }
        for (int i = 0; i < prefix.length; i++) {
            if ((b[i] & 0xFF) != prefix[i]) {
                return false;
            }
        }
        return true;
    }

    private static int indexOf(byte[] haystack, byte[] needle, int limit) {
        int max = Math.min(haystack.length, limit + needle.length) - needle.length;
        for (int i = 0; i <= max; i++) {
            int j = 0;
            while (j < needle.length && haystack[i + j] == needle[j]) {
                j++;
            }
            if (j == needle.length) {
                return i;
            }
        }
        return -1;
    }
}
