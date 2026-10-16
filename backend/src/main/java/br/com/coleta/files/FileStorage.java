package br.com.coleta.files;

import java.io.InputStream;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;

/**
 * Porta de armazenamento de arquivos. Fase A: disco local com URLs assinadas por HMAC.
 * Fase B: S3 com URLs pre-assinadas. Ambos devem passar no mesmo FileStorageContractTest.
 */
public interface FileStorage {

    /** URL para enviar um arquivo; o tamanho exato fica fixado na assinatura. */
    SignedUrl signedUpload(String key, long sizeBytes, String contentType, Duration validity);

    /** URL para baixar um arquivo, sempre como anexo. */
    SignedUrl signedDownload(String key, String downloadFileName, Duration validity);

    Optional<StoredObject> stat(String key);

    InputStream open(String key);

    void delete(String key);

    record SignedUrl(URI url, Instant expiresAt, Map<String, String> requiredHeaders) {
    }

    record StoredObject(String key, long sizeBytes, Instant lastModified) {
    }
}
