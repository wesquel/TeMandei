package br.com.temandei.files.internal;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import br.com.temandei.files.FileStorage;
import br.com.temandei.shared.web.ApiException;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Armazenamento em disco para a Fase A. Reproduz o que o S3 fara na Fase B: o navegador envia e baixa
 * direto por URLs assinadas e de curta duracao, e a aplicacao nunca recebe o arquivo como parte de outra
 * requisicao. A assinatura (HMAC-SHA256) cobre a operacao, a chave, o tamanho exato, o tipo e a validade;
 * mudar qualquer um deles invalida a URL.
 */
@Component
@ConditionalOnProperty(name = "temandei.storage.type", havingValue = "local", matchIfMissing = true)
class LocalFileStorage implements FileStorage {

    static final String OBJECT_PATH = "/api/storage/object";
    private static final Pattern MEDIA_TYPE = Pattern.compile("^[a-z]+/[a-z0-9.+-]+$");
    private static final Pattern KEY = Pattern.compile(
            "^[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");

    private final Path root;
    private final byte[] secret;
    private final long maxFileBytes;
    private final Clock clock;

    LocalFileStorage(StorageProperties properties, Clock clock) {
        this.root = Path.of(properties.local().root()).toAbsolutePath().normalize();
        this.secret = properties.signingKey().getBytes(StandardCharsets.UTF_8);
        this.maxFileBytes = properties.maxFileBytes();
        this.clock = clock;
    }

    // ---------------------------------------------------------------- FileStorage

    @Override
    public SignedUrl signedUpload(String key, long sizeBytes, String contentType, Duration validity) {
        requireKey(key);
        if (sizeBytes < 1 || sizeBytes > maxFileBytes) {
            throw new IllegalArgumentException("Tamanho fora do permitido: " + sizeBytes);
        }
        if (contentType == null || contentType.isBlank() || contentType.length() > 100
                || contentType.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Tipo de conteudo invalido");
        }
        long exp = expiry(validity);
        String signature = sign("PUT", key, String.valueOf(sizeBytes), contentType, String.valueOf(exp));
        URI url = URI.create(OBJECT_PATH + "?op=PUT&key=" + enc(key) + "&size=" + sizeBytes + "&ct=" + enc(contentType)
                + "&exp=" + exp + "&sig=" + signature);
        return new SignedUrl(url, Instant.ofEpochSecond(exp), Map.of("Content-Type", contentType));
    }

    @Override
    public SignedUrl signedDownload(String key, String downloadFileName, Duration validity) {
        requireKey(key);
        String name = downloadFileName == null || downloadFileName.isBlank() ? "arquivo" : downloadFileName;
        long exp = expiry(validity);
        String signature = sign("GET", key, name, "", String.valueOf(exp));
        URI url = URI.create(OBJECT_PATH + "?op=GET&key=" + enc(key) + "&name=" + enc(name) + "&exp=" + exp
                + "&sig=" + signature);
        return new SignedUrl(url, Instant.ofEpochSecond(exp), Map.of());
    }

    @Override
    public SignedUrl signedView(String key, String fileName, String contentType, Duration validity) {
        requireKey(key);
        if (contentType == null || !MEDIA_TYPE.matcher(contentType).matches()) {
            throw new IllegalArgumentException("Tipo de conteudo invalido");
        }
        String name = fileName == null || fileName.isBlank() ? "arquivo" : fileName;
        long exp = expiry(validity);
        String signature = sign("VIEW", key, name, contentType, String.valueOf(exp));
        URI url = URI.create(OBJECT_PATH + "?op=VIEW&key=" + enc(key) + "&name=" + enc(name) + "&ct=" + enc(contentType)
                + "&exp=" + exp + "&sig=" + signature);
        return new SignedUrl(url, Instant.ofEpochSecond(exp), Map.of());
    }

    @Override
    public Optional<StoredObject> stat(String key) {
        Path path = pathOf(key);
        try {
            return Optional.of(new StoredObject(key, Files.size(path), Files.getLastModifiedTime(path).toInstant()));
        } catch (NoSuchFileException e) {
            return Optional.empty();
        } catch (IOException e) {
            throw new IllegalStateException("Falha ao consultar o arquivo " + key, e);
        }
    }

    @Override
    public InputStream open(String key) {
        try {
            return Files.newInputStream(pathOf(key));
        } catch (NoSuchFileException e) {
            throw new IllegalStateException("Arquivo inexistente: " + key, e);
        } catch (IOException e) {
            throw new IllegalStateException("Falha ao abrir o arquivo " + key, e);
        }
    }

    @Override
    public void replace(String key, byte[] content) {
        Path target = pathOf(key);
        if (!Files.isRegularFile(target)) {
            throw new IllegalStateException("Arquivo inexistente: " + key);
        }
        Path temp = target.resolveSibling(target.getFileName() + ".part-" + UUID.randomUUID());
        try {
            Files.write(temp, content, StandardOpenOption.CREATE_NEW);
            Files.move(temp, target, java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                    java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            try {
                Files.deleteIfExists(temp);
            } catch (IOException ignored) {
                // melhor esforco
            }
            throw new IllegalStateException("Falha ao substituir o arquivo " + key, e);
        }
    }

    @Override
    public void put(String key, byte[] content) {
        Path target = pathOf(key);
        Path temp = target.resolveSibling(target.getFileName() + ".part-" + UUID.randomUUID());
        try {
            Files.createDirectories(target.getParent());
            Files.write(temp, content, StandardOpenOption.CREATE_NEW);
            Files.move(temp, target, java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                    java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            try {
                Files.deleteIfExists(temp);
            } catch (IOException ignored) {
                // melhor esforco
            }
            throw new IllegalStateException("Falha ao gravar o arquivo " + key, e);
        }
    }

    @Override
    public void delete(String key) {
        try {
            Files.deleteIfExists(pathOf(key));
        } catch (IOException e) {
            throw new IllegalStateException("Falha ao apagar o arquivo " + key, e);
        }
    }

    // ------------------------------------------------ usado pelo controlador HTTP

    /** Valida a URL assinada de envio e grava o corpo. Tudo que nao confere vira 403/400, sem detalhes. */
    void acceptUpload(String key, long size, String contentType, long exp, String signature, long contentLength,
                      String requestContentType, InputStream body) {
        verify(sign("PUT", key, String.valueOf(size), contentType, String.valueOf(exp)), signature, exp);
        requireKeyOrForbidden(key);
        if (contentLength != size) {
            throw ApiException.badRequest("TAMANHO_DIVERGENTE", "O tamanho enviado é diferente do combinado.");
        }
        if (requestContentType == null || !essence(requestContentType).equalsIgnoreCase(essence(contentType))) {
            throw ApiException.badRequest("TIPO_DIVERGENTE", "O tipo do arquivo é diferente do combinado.");
        }
        Path target = pathOf(key);
        if (Files.exists(target)) {
            throw ApiException.conflict("ARQUIVO_JA_EXISTE", "Este arquivo já foi enviado.");
        }
        Path temp = target.resolveSibling(target.getFileName() + ".part-" + UUID.randomUUID());
        try {
            Files.createDirectories(target.getParent());
            long copied;
            try (OutputStream out = Files.newOutputStream(temp, StandardOpenOption.CREATE_NEW)) {
                copied = copyAtMost(body, out, size + 1);
            }
            if (copied != size) {
                Files.deleteIfExists(temp);
                throw ApiException.badRequest("TAMANHO_DIVERGENTE", "O tamanho enviado é diferente do combinado.");
            }
            Files.move(temp, target);
        } catch (IOException e) {
            try {
                Files.deleteIfExists(temp);
            } catch (IOException ignored) {
                // melhor esforco
            }
            throw new IllegalStateException("Falha ao gravar o arquivo " + key, e);
        }
    }

    /** Valida a URL assinada de download e devolve o caminho. */
    Download prepareDownload(String key, String name, long exp, String signature) {
        verify(sign("GET", key, name, "", String.valueOf(exp)), signature, exp);
        requireKeyOrForbidden(key);
        Path path = pathOf(key);
        if (!Files.isRegularFile(path)) {
            throw ApiException.notFound("ARQUIVO_NAO_ENCONTRADO", "Arquivo não encontrado.");
        }
        return new Download(path, name);
    }

    /** Valida a URL assinada de visualizacao inline e devolve o caminho; o tipo vem da assinatura, nunca do cliente. */
    Download prepareView(String key, String name, String contentType, long exp, String signature) {
        if (contentType == null || !MEDIA_TYPE.matcher(contentType).matches()) {
            throw ApiException.forbidden("URL_INVALIDA", "Este endereço é inválido ou expirou.");
        }
        verify(sign("VIEW", key, name, contentType, String.valueOf(exp)), signature, exp);
        requireKeyOrForbidden(key);
        Path path = pathOf(key);
        if (!Files.isRegularFile(path)) {
            throw ApiException.notFound("ARQUIVO_NAO_ENCONTRADO", "Arquivo não encontrado.");
        }
        return new Download(path, name);
    }

    record Download(Path path, String name) {
    }

    // ------------------------------------------------------------------- apoio

    private long expiry(Duration validity) {
        return clock.instant().plus(validity).getEpochSecond();
    }

    private void verify(String expected, String given, long exp) {
        boolean valid = given != null
                && MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), given.getBytes(StandardCharsets.UTF_8));
        if (!valid || exp < clock.instant().getEpochSecond()) {
            throw ApiException.forbidden("URL_INVALIDA", "Este endereço é inválido ou expirou.");
        }
    }

    private String sign(String... parts) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] digest = mac.doFinal(String.join("\n", parts).getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC indisponivel", e);
        }
    }

    private Path pathOf(String key) {
        requireKey(key);
        Path path = root.resolve(key).normalize();
        if (!path.startsWith(root)) {
            throw new IllegalArgumentException("Chave fora da pasta de armazenamento");
        }
        return path;
    }

    private static void requireKey(String key) {
        if (key == null || !KEY.matcher(key).matches()) {
            throw new IllegalArgumentException("Chave de armazenamento invalida");
        }
    }

    private static void requireKeyOrForbidden(String key) {
        if (key == null || !KEY.matcher(key).matches()) {
            throw ApiException.forbidden("URL_INVALIDA", "Este endereço é inválido ou expirou.");
        }
    }

    private static long copyAtMost(InputStream in, OutputStream out, long limit) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        int read;
        while (total < limit && (read = in.read(buffer, 0, (int) Math.min(buffer.length, limit - total))) != -1) {
            out.write(buffer, 0, read);
            total += read;
        }
        return total;
    }

    private static String essence(String contentType) {
        int semicolon = contentType.indexOf(';');
        return (semicolon < 0 ? contentType : contentType.substring(0, semicolon)).trim();
    }

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
