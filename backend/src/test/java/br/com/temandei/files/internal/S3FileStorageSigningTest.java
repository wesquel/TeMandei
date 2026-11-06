package br.com.temandei.files.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

import br.com.temandei.files.FileStorage;
import br.com.temandei.files.StorageKeys;

import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import org.junit.jupiter.api.Test;

/**
 * O que as URLs assinadas do S3 prometem, conferido SEM rede e sem AWS (a assinatura e calculada localmente com credenciais de mentira):
 * o tamanho e o tipo ficam assinados, o segundo envio e barrado, o download sai como anexo e a visualizacao so com o tipo informado.
 * O comportamento do S3 de verdade (403, 404, 412) e conferido por {@link S3FileStorageContractTest}, quando ha um bucket de teste.
 */
class S3FileStorageSigningTest {

    private static final String BUCKET = "temandei-teste";
    private static final String PDF = "application/pdf";
    private static final StaticCredentialsProvider CREDENTIALS = StaticCredentialsProvider.create(
            AwsBasicCredentials.create("AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"));

    private final S3Client client = S3Client.builder().region(Region.SA_EAST_1).credentialsProvider(CREDENTIALS).build();
    private final S3Presigner presigner = S3Presigner.builder().region(Region.SA_EAST_1).credentialsProvider(CREDENTIALS).build();

    private S3FileStorage storage(String bucket, String prefix) {
        return new S3FileStorage(new StorageProperties("x".repeat(32), 26L * 1024 * 1024, new StorageProperties.Local("./data/files"),
                new StorageProperties.S3(bucket, "sa-east-1", prefix)), client, presigner);
    }

    private S3FileStorage storage() {
        return storage(BUCKET, "");
    }

    private static Map<String, String> query(URI url) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String pair : url.getRawQuery().split("&")) {
            int eq = pair.indexOf('=');
            out.put(pair.substring(0, eq), URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8));
        }
        return out;
    }

    private static Map<String, String> lowercased(Map<String, String> headers) {
        return headers.entrySet().stream().collect(Collectors.toMap(e -> e.getKey().toLowerCase(Locale.ROOT), Map.Entry::getValue));
    }

    @Test
    void theUploadUrlPointsAtTheBucketAndSignsSizeTypeAndTheBanOnOverwriting() {
        String key = StorageKeys.newKey();

        FileStorage.SignedUrl upload = storage().signedUpload(key, 1234, PDF, Duration.ofMinutes(5));

        assertThat(upload.url().getHost()).isEqualTo(BUCKET + ".s3.sa-east-1.amazonaws.com");
        assertThat(upload.url().getPath()).isEqualTo("/" + key);
        Map<String, String> q = query(upload.url());
        assertThat(q).containsEntry("X-Amz-Algorithm", "AWS4-HMAC-SHA256").containsEntry("X-Amz-Expires", "300");
        assertThat(q.get("X-Amz-SignedHeaders").split(";")).as("o que a AWS confere na hora do envio")
                .contains("content-length", "content-type", "if-none-match", "host");
        assertThat(lowercased(upload.requiredHeaders())).as("o que o navegador precisa mandar")
                .containsEntry("content-type", PDF).containsEntry("if-none-match", "*")
                .doesNotContainKeys("host", "content-length");
        assertThat(upload.expiresAt()).isAfter(java.time.Instant.now());
    }

    @Test
    void theUploadUrlAsksForNoChecksumTheBrowserCouldNotProvide() {
        FileStorage.SignedUrl upload = storage().signedUpload(StorageKeys.newKey(), 10, PDF, Duration.ofMinutes(5));

        assertThat(upload.url().getRawQuery().toLowerCase(Locale.ROOT)).doesNotContain("checksum");
        assertThat(lowercased(upload.requiredHeaders()).keySet()).noneMatch(name -> name.contains("checksum"));
    }

    @Test
    void theDownloadUrlAlwaysComesOutAsAnAttachmentOfNoParticularType() {
        FileStorage.SignedUrl download = storage().signedDownload(StorageKeys.newKey(), "extrato setembro.pdf", Duration.ofMinutes(1));

        Map<String, String> q = query(download.url());
        assertThat(q.get("response-content-disposition")).startsWith("attachment").contains("extrato");
        assertThat(q.get("response-content-type")).isEqualTo("application/octet-stream");
        assertThat(q.get("response-cache-control")).contains("no-store");
        assertThat(download.requiredHeaders()).isEmpty();
    }

    @Test
    void theViewUrlIsInlineWithTheGivenTypeAndNothingElse() {
        FileStorage.SignedUrl view = storage().signedView(StorageKeys.newKey(), "a.pdf", PDF, Duration.ofMinutes(1));

        Map<String, String> q = query(view.url());
        assertThat(q.get("response-content-disposition")).startsWith("inline");
        assertThat(q.get("response-content-type")).isEqualTo(PDF);
        assertThatThrownBy(() -> storage().signedView(StorageKeys.newKey(), "a.pdf", "texto livre; script", Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void unsafeKeysImpossibleSizesAndStrangeTypesAreRefusedBeforeSigning() {
        S3FileStorage storage = storage();
        assertThatThrownBy(() -> storage.signedUpload("../fora", 10, PDF, Duration.ofMinutes(1))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.signedUpload("cliente-joao/extrato.pdf", 10, PDF, Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.signedUpload(StorageKeys.newKey(), 0, PDF, Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.signedUpload(StorageKeys.newKey(), 26L * 1024 * 1024 + 1, PDF, Duration.ofMinutes(1)))
                .as("acima de 25 MB").isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.signedUpload(StorageKeys.newKey(), 10, "application/pdf\r\nX-Evil: 1", Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.stat("../../etc/passwd")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.signedDownload(null, "x.pdf", Duration.ofMinutes(1))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void theKeyPrefixIsPartOfTheObjectPath() {
        String key = StorageKeys.newKey();

        FileStorage.SignedUrl upload = storage(BUCKET, "contrato/abc/").signedUpload(key, 10, PDF, Duration.ofMinutes(1));

        assertThat(upload.url().getPath()).isEqualTo("/contrato/abc/" + key);
    }

    @Test
    void withoutABucketTheStorageRefusesToStart() {
        assertThatThrownBy(() -> storage("", "")).isInstanceOf(IllegalStateException.class).hasMessageContaining("bucket");
    }
}
