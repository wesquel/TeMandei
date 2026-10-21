package br.com.temandei.requests.internal;

import java.text.Normalizer;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Nomes que vao para dentro do ZIP e para o cabecalho de download: sem barras (nada escapa da pasta), sem caracteres que o
 * Windows ou o macOS recusam, sem nomes reservados e sem repeticao. Nada daqui aparece no armazenamento: la as chaves sao
 * aleatorias.
 */
final class ExportNames {

    private static final Pattern FORBIDDEN = Pattern.compile("[\\\\/:*?\"<>|\\p{Cntrl}]+");
    private static final Pattern SPACES = Pattern.compile("\\s+");
    private static final Pattern RESERVED = Pattern.compile("^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\..*)?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern EXTENSION = Pattern.compile("^[A-Za-z0-9]{1,8}$");

    private final Set<String> used = new HashSet<>();

    /** Limpa um trecho de nome (pasta ou arquivo sem extensao). */
    static String clean(String text, int max) {
        String s = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFC);
        s = FORBIDDEN.matcher(s).replaceAll(" ");
        s = SPACES.matcher(s).replaceAll(" ").strip();
        while (s.startsWith(".") || s.endsWith(".") || s.endsWith(" ")) {
            s = s.replaceAll("^\\.+", "").replaceAll("[. ]+$", "").strip();
        }
        if (s.isEmpty()) {
            s = "sem nome";
        }
        if (RESERVED.matcher(s).matches()) {
            s = "_" + s;
        }
        if (s.length() > max) {
            s = s.substring(0, max).strip();
            if (Character.isHighSurrogate(s.charAt(s.length() - 1))) {
                s = s.substring(0, s.length() - 1);
            }
        }
        return s;
    }

    /** A extensao do nome original, se parecer uma extensao de verdade; senao, a que combina com o tipo. */
    static String extension(String originalName, String mediaType) {
        if (originalName != null) {
            int dot = originalName.lastIndexOf('.');
            if (dot >= 0 && dot < originalName.length() - 1) {
                String ext = originalName.substring(dot + 1);
                if (EXTENSION.matcher(ext).matches()) {
                    return ext.toLowerCase(Locale.ROOT);
                }
            }
        }
        return switch (mediaType == null ? "" : mediaType) {
            case "application/pdf" -> "pdf";
            case "image/jpeg" -> "jpg";
            case "image/png" -> "png";
            case "text/plain" -> "txt";
            default -> "bin";
        };
    }

    /** Devolve {@code base.ext}, ou {@code base (2).ext}, {@code base (3).ext}... se o caminho ja foi usado nesta pasta. */
    String unique(String folder, String base, String extension) {
        String name = base + "." + extension;
        int n = 2;
        while (!used.add((folder + "/" + name).toLowerCase(Locale.ROOT))) {
            name = base + " (" + n++ + ")." + extension;
        }
        return name;
    }
}
