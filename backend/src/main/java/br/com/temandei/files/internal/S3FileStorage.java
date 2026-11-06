package br.com.temandei.files.internal;

import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import br.com.temandei.files.FileStorage;

import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedGetObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ContentDisposition;
import org.springframework.stereotype.Component;

/**
 * Armazenamento no S3 (producao). O navegador envia e baixa DIRETO do bucket por URLs pre-assinadas de curta duracao, e o servidor nunca
 * recebe o arquivo como parte de outra requisicao. A assinatura (SigV4) cobre a operacao, a chave, a validade e, no envio, o tamanho exato
 * (Content-Length) e o tipo (Content-Type): mudar qualquer um deles invalida a URL. Um objeto nunca e sobrescrito pelo navegador
 * ({@code If-None-Match: *}, o segundo envio recebe 412).
 * <p>
 * O que o S3 NAO consegue, ao contrario do adaptador local: acrescentar {@code X-Content-Type-Options: nosniff} e {@code frame-ancestors} na
 * resposta. Compensamos forcando o tipo e a disposicao na propria URL assinada: o download sai sempre como {@code attachment} e
 * {@code application/octet-stream}, e a visualizacao so aceita o tipo informado (PDF e imagens ja inspecionados e recodificados).
 */
@Component
@ConditionalOnProperty(name = "temandei.storage.type", havingValue = "s3")
class S3FileStorage implements FileStorage {

    private static final Pattern MEDIA_TYPE = Pattern.compile("^[a-z]+/[a-z0-9.+-]+$");
    private static final Pattern KEY = Pattern.compile(
            "^[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
    private static final String OCTET_STREAM = "application/octet-stream";
    /** O navegador define estes dois sozinho (e nao deixa o codigo definir); o resto do que foi assinado ele precisa enviar igual. */
    private static final Set<String> SET_BY_THE_BROWSER = Set.of("host", "content-length");

    private final S3Client s3;
    private final S3Presigner presigner;
    private final String bucket;
    private final String prefix;
    private final long maxFileBytes;

    S3FileStorage(StorageProperties properties, S3Client s3, S3Presigner presigner) {
        String name = properties.s3().bucket();
        if (name == null || name.isBlank()) {
            throw new IllegalStateException("temandei.storage.s3.bucket e obrigatorio com temandei.storage.type=s3");
        }
        this.bucket = name;
        this.prefix = properties.s3().keyPrefix() == null ? "" : properties.s3().keyPrefix();
        this.maxFileBytes = properties.maxFileBytes();
        this.s3 = s3;
        this.presigner = presigner;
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
        PutObjectRequest request = PutObjectRequest.builder()
                .bucket(bucket).key(objectKey(key))
                .contentType(contentType).contentLength(sizeBytes)
                .ifNoneMatch("*")
                .build();
        PresignedPutObjectRequest presigned = presigner.presignPutObject(PutObjectPresignRequest.builder()
                .signatureDuration(validity).putObjectRequest(request).build());
        return new SignedUrl(URI.create(presigned.url().toString()), presigned.expiration(), headersToSend(presigned.signedHeaders()));
    }

    @Override
    public SignedUrl signedDownload(String key, String downloadFileName, Duration validity) {
        requireKey(key);
        String name = downloadFileName == null || downloadFileName.isBlank() ? "arquivo" : downloadFileName;
        GetObjectRequest request = GetObjectRequest.builder()
                .bucket(bucket).key(objectKey(key))
                .responseContentType(OCTET_STREAM)
                .responseContentDisposition(ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .responseCacheControl("private, no-store")
                .build();
        return presignGet(request, validity);
    }

    @Override
    public SignedUrl signedView(String key, String fileName, String contentType, Duration validity) {
        requireKey(key);
        if (contentType == null || !MEDIA_TYPE.matcher(contentType).matches()) {
            throw new IllegalArgumentException("Tipo de conteudo invalido");
        }
        String name = fileName == null || fileName.isBlank() ? "arquivo" : fileName;
        GetObjectRequest request = GetObjectRequest.builder()
                .bucket(bucket).key(objectKey(key))
                .responseContentType(contentType)
                .responseContentDisposition(ContentDisposition.inline().filename(name, StandardCharsets.UTF_8).build().toString())
                .responseCacheControl("private, no-store")
                .build();
        return presignGet(request, validity);
    }

    @Override
    public Optional<StoredObject> stat(String key) {
        requireKey(key);
        try {
            HeadObjectResponse head = s3.headObject(b -> b.bucket(bucket).key(objectKey(key)));
            return Optional.of(new StoredObject(key, head.contentLength(), head.lastModified()));
        } catch (NoSuchKeyException e) {
            return Optional.empty();
        } catch (S3Exception e) {
            if (e.statusCode() == 404) {
                return Optional.empty();
            }
            throw new IllegalStateException("Falha ao consultar o arquivo " + key, e);
        } catch (SdkException e) {
            throw new IllegalStateException("Falha ao consultar o arquivo " + key, e);
        }
    }

    @Override
    public InputStream open(String key) {
        requireKey(key);
        try {
            return s3.getObject(GetObjectRequest.builder().bucket(bucket).key(objectKey(key)).build());
        } catch (NoSuchKeyException e) {
            throw new IllegalStateException("Arquivo inexistente: " + key, e);
        } catch (SdkException e) {
            throw new IllegalStateException("Falha ao abrir o arquivo " + key, e);
        }
    }

    @Override
    public void replace(String key, byte[] content) {
        requireKey(key);
        String contentType;
        try {
            contentType = s3.headObject(b -> b.bucket(bucket).key(objectKey(key))).contentType();
        } catch (NoSuchKeyException e) {
            throw new IllegalStateException("Arquivo inexistente: " + key, e);
        } catch (S3Exception e) {
            if (e.statusCode() == 404) {
                throw new IllegalStateException("Arquivo inexistente: " + key, e);
            }
            throw new IllegalStateException("Falha ao substituir o arquivo " + key, e);
        } catch (SdkException e) {
            throw new IllegalStateException("Falha ao substituir o arquivo " + key, e);
        }
        write(key, content, contentType);
    }

    @Override
    public void put(String key, byte[] content) {
        requireKey(key);
        write(key, content, null);
    }

    @Override
    public void delete(String key) {
        requireKey(key);
        try {
            s3.deleteObject(b -> b.bucket(bucket).key(objectKey(key)));
        } catch (SdkException e) {
            throw new IllegalStateException("Falha ao apagar o arquivo " + key, e);
        }
    }

    // ------------------------------------------------------------------- apoio

    private void write(String key, byte[] content, String contentType) {
        try {
            PutObjectRequest.Builder request = PutObjectRequest.builder().bucket(bucket).key(objectKey(key));
            if (contentType != null && !contentType.isBlank()) {
                request.contentType(contentType);
            }
            s3.putObject(request.build(), RequestBody.fromBytes(content));
        } catch (SdkException e) {
            throw new IllegalStateException("Falha ao gravar o arquivo " + key, e);
        }
    }

    private SignedUrl presignGet(GetObjectRequest request, Duration validity) {
        PresignedGetObjectRequest presigned = presigner.presignGetObject(GetObjectPresignRequest.builder()
                .signatureDuration(validity).getObjectRequest(request).build());
        return new SignedUrl(URI.create(presigned.url().toString()), presigned.expiration(), Map.of());
    }

    /** Os cabecalhos que o navegador precisa mandar IGUAIS aos assinados (menos os que ele define sozinho). */
    private static Map<String, String> headersToSend(Map<String, java.util.List<String>> signed) {
        Map<String, String> out = new LinkedHashMap<>();
        signed.forEach((name, values) -> {
            if (!SET_BY_THE_BROWSER.contains(name.toLowerCase(java.util.Locale.ROOT)) && !values.isEmpty()) {
                out.put(name, values.get(0));
            }
        });
        return out;
    }

    private String objectKey(String key) {
        return prefix + key;
    }

    private static void requireKey(String key) {
        if (key == null || !KEY.matcher(key).matches()) {
            throw new IllegalArgumentException("Chave de armazenamento invalida");
        }
    }
}
