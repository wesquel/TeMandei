package br.com.temandei.requests.internal;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Regras do que o cliente final pode enviar. Valem so pelo que o cliente declara (extensao); a conferencia do conteudo
 * real (bytes, macros, PDF ativo) e da semana 4. O tipo de conteudo guardado e SEMPRE o canonico da extensao, nunca o que
 * o navegador informou.
 */
final class UploadRules {

    static final int MAX_FILES_PER_ITEM = 20;
    static final long MAX_BYTES_PER_REQUEST = 300L * 1024 * 1024;

    /** Extensao permitida -> tipo de conteudo canonico (seção 12 do documento: PDF, JPG, PNG, HEIC, XLSX, CSV, XML, OFX). */
    private static final Map<String, String> ALLOWED = Map.of(
            "pdf", "application/pdf",
            "jpg", "image/jpeg",
            "jpeg", "image/jpeg",
            "png", "image/png",
            "heic", "image/heic",
            "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "csv", "text/csv",
            "xml", "application/xml",
            "ofx", "application/x-ofx");

    private UploadRules() {
    }

    static List<String> extensions() {
        return ALLOWED.keySet().stream().sorted().toList();
    }

    /** O tipo canonico da extensao do arquivo, ou vazio se a extensao nao e permitida. */
    static Optional<String> contentTypeOf(String fileName) {
        return extensionOf(fileName).map(ALLOWED::get);
    }

    static Optional<String> extensionOf(String fileName) {
        int dot = fileName.lastIndexOf('.');
        if (dot < 0 || dot == fileName.length() - 1) {
            return Optional.empty();
        }
        String extension = fileName.substring(dot + 1).toLowerCase(Locale.ROOT);
        return ALLOWED.containsKey(extension) ? Optional.of(extension) : Optional.empty();
    }

    /** Tira caminho, caracteres de controle e simbolos perigosos do nome; o nome so serve de rotulo. */
    static String sanitizeName(String raw) {
        String name = raw.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1);
        name = Normalizer.normalize(name, Normalizer.Form.NFC)
                .replaceAll("\\p{Cntrl}", "")
                .replaceAll("[<>:\"|?*]", "_")
                .trim();
        if (name.length() > 150) {
            int dot = name.lastIndexOf('.');
            String extension = dot > 0 ? name.substring(dot) : "";
            name = name.substring(0, 150 - extension.length()) + extension;
        }
        return name.isEmpty() ? "arquivo" : name;
    }
}
