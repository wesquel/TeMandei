package br.com.temandei.files.internal;

import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HexFormat;

import br.com.temandei.files.FileInspector;
import br.com.temandei.files.FileStorage;

import org.springframework.stereotype.Component;

@Component
class FileInspectorImpl implements FileInspector {

    private final FileStorage storage;
    private final long maxFileBytes;

    FileInspectorImpl(FileStorage storage, StorageProperties properties) {
        this.storage = storage;
        this.maxFileBytes = properties.maxFileBytes();
    }

    @Override
    public Verdict inspect(String key, String fileName) {
        byte[] content = read(key);
        try {
            ContentKind kind = ContentKind.ofExtension(fileName).orElseThrow(() -> new Rejection("TIPO_NAO_PERMITIDO",
                    "Esse tipo de arquivo não é aceito."));
            if (content.length == 0) {
                throw new Rejection("ARQUIVO_VAZIO", "O arquivo está vazio.");
            }
            if (!kind.matchesSignature(content)) {
                throw new Rejection("CONTEUDO_DIFERENTE", "Este arquivo não é um " + kind.label() + " de verdade: o conteúdo "
                        + "não bate com a extensão. Confira se enviou o arquivo certo.");
            }
            byte[] result = content;
            switch (kind) {
                case PDF -> PdfCheck.verify(content);
                case XLSX -> XlsxCheck.verify(content);
                case JPEG, PNG -> result = ImageSanitizer.sanitize(content, kind);
                case CSV, XML, OFX -> TextCheck.verify(content, kind);
                case HEIC -> {
                    // O Java nao decodifica HEIC: so a assinatura e conferida e o conteudo fica como veio (com EXIF).
                    // O navegador do iPhone converte para JPEG antes do envio (ADR 0013).
                }
            }
            boolean recoded = !Arrays.equals(result, content);
            if (recoded) {
                storage.replace(key, result);
            }
            return new Accepted(result.length, sha256(result), recoded);
        } catch (Rejection rejection) {
            return new Rejected(rejection.reason(), rejection.getMessage());
        }
    }

    private byte[] read(String key) {
        try (InputStream in = storage.open(key)) {
            byte[] content = in.readNBytes((int) Math.min(Integer.MAX_VALUE - 8, maxFileBytes + 1));
            if (content.length > maxFileBytes) {
                throw new IllegalStateException("Arquivo maior que o limite: " + key);
            }
            return content;
        } catch (IOException e) {
            throw new IllegalStateException("Falha ao ler o arquivo " + key, e);
        }
    }

    private static String sha256(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
