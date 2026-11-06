package br.com.temandei.files;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

/**
 * Contrato que TODO adaptador de {@link FileStorage} precisa cumprir. O adaptador local passa por ele agora; o do S3
 * (Fase B) passa pelo mesmo conjunto, entao o fluxo de envio se comporta igual nos dois ambientes.
 * <p>
 * Quem implementa informa como executar um envio (PUT) e um download (GET) na URL assinada e como adulterar uma URL.
 */
public interface FileStorageContract {

    FileStorage storage();

    HttpResult put(FileStorage.SignedUrl url, byte[] body);

    HttpResult get(FileStorage.SignedUrl url);

    /** Devolve a mesma URL com algo do que foi assinado alterado (por exemplo o tamanho ou a assinatura). */
    FileStorage.SignedUrl tampered(FileStorage.SignedUrl url);

    // ---- pontos em que o adaptador pode, legitimamente, se comportar de outro jeito (o local e o padrao)

    /** O adaptador local responde com {@code X-Content-Type-Options: nosniff}; o S3 nao consegue acrescentar esse cabecalho. */
    default boolean addsNosniff() {
        return true;
    }

    /** Status aceitos ao enviar de novo para uma chave que ja existe (local: 409; S3 com {@code If-None-Match: *}: 412). */
    default List<Integer> overwriteStatuses() {
        return List.of(409);
    }

    /** A URL de visualizacao alterada para virar um download (nenhum adaptador pode permitir que isso funcione). */
    default FileStorage.SignedUrl viewTurnedIntoDownload(FileStorage.SignedUrl view) {
        return new FileStorage.SignedUrl(java.net.URI.create(view.url().toString().replace("op=VIEW", "op=GET")), view.expiresAt(),
                view.requiredHeaders());
    }

    record HttpResult(int status, byte[] body, Map<String, List<String>> headers) {

        public String header(String name) {
            return headers.entrySet().stream().filter(e -> e.getKey().equalsIgnoreCase(name))
                    .flatMap(e -> e.getValue().stream()).findFirst().orElse("");
        }
    }

    byte[] SAMPLE = "Extrato de setembro: conteúdo de teste.".getBytes(StandardCharsets.UTF_8);
    String PDF = "application/pdf";

    private FileStorage.SignedUrl uploadUrl(String key, long size, Duration validity) {
        return storage().signedUpload(key, size, PDF, validity);
    }

    @Test
    default void uploadedFileCanBeStatedReadAndDownloadedAsAttachment() throws IOException {
        String key = StorageKeys.newKey();

        HttpResult upload = put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE);
        assertThat(upload.status()).isBetween(200, 299);

        assertThat(storage().stat(key)).hasValueSatisfying(object -> {
            assertThat(object.key()).isEqualTo(key);
            assertThat(object.sizeBytes()).isEqualTo(SAMPLE.length);
        });
        try (InputStream in = storage().open(key)) {
            assertThat(in.readAllBytes()).isEqualTo(SAMPLE);
        }

        HttpResult download = get(storage().signedDownload(key, "extrato setembro.pdf", Duration.ofMinutes(1)));
        assertThat(download.status()).isEqualTo(200);
        assertThat(download.body()).isEqualTo(SAMPLE);
        assertThat(download.header("Content-Disposition")).startsWith("attachment").contains("extrato");
        assertThat(download.header("Content-Type")).doesNotContain("pdf").doesNotContain("html");
        if (addsNosniff()) {
            assertThat(download.header("X-Content-Type-Options")).isEqualToIgnoringCase("nosniff");
        }
    }

    @Test
    default void viewUrlShowsTheFileInlineWithTheSignedTypeAndNeverSniffs() throws Exception {
        String key = StorageKeys.newKey();
        assertThat(put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE).status()).isBetween(200, 299);

        HttpResult view = get(storage().signedView(key, "extrato setembro.pdf", "application/pdf", Duration.ofMinutes(1)));

        assertThat(view.status()).isEqualTo(200);
        assertThat(view.body()).isEqualTo(SAMPLE);
        assertThat(view.header("Content-Disposition")).startsWith("inline").contains("extrato");
        assertThat(view.header("Content-Type")).isEqualToIgnoringCase("application/pdf");
        if (addsNosniff()) {
            assertThat(view.header("X-Content-Type-Options")).isEqualToIgnoringCase("nosniff");
        }
    }

    @Test
    default void viewUrlCannotBeUsedToChangeTheTypeAndExpires() throws Exception {
        String key = StorageKeys.newKey();
        assertThat(put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE).status()).isBetween(200, 299);
        FileStorage.SignedUrl view = storage().signedView(key, "a.pdf", "application/pdf", Duration.ofMinutes(1));

        FileStorage.SignedUrl otherType = new FileStorage.SignedUrl(
                java.net.URI.create(view.url().toString().replace("application%2Fpdf", "text%2Fhtml")), view.expiresAt(), view.requiredHeaders());
        FileStorage.SignedUrl asDownload = viewTurnedIntoDownload(view);

        assertThat(get(otherType).status()).isBetween(400, 499);
        assertThat(get(asDownload).status()).isBetween(400, 499);
        assertThatThrownBy(() -> storage().signedView(key, "a.pdf", "texto livre; script", Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    default void sizeThatDiffersFromTheSignedOneIsRejectedAndNothingIsStored() {
        String key = StorageKeys.newKey();
        FileStorage.SignedUrl url = uploadUrl(key, 10, Duration.ofMinutes(5));

        assertThat(put(url, new byte[11]).status()).isBetween(400, 499);
        assertThat(put(url, new byte[9]).status()).isBetween(400, 499);
        assertThat(storage().stat(key)).isEmpty();
    }

    @Test
    default void expiredUrlsAreRejected() throws InterruptedException {
        String key = StorageKeys.newKey();
        FileStorage.SignedUrl url = uploadUrl(key, SAMPLE.length, Duration.ofSeconds(1));
        Thread.sleep(2_200);

        assertThat(put(url, SAMPLE).status()).isEqualTo(403);
        assertThat(storage().stat(key)).isEmpty();
    }

    @Test
    default void tamperedUrlsAreRejected() {
        String key = StorageKeys.newKey();
        FileStorage.SignedUrl url = tampered(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)));

        assertThat(put(url, SAMPLE).status()).isEqualTo(403);
        assertThat(storage().stat(key)).isEmpty();
    }

    @Test
    default void anUploadUrlCannotDownloadAndADownloadUrlCannotUpload() {
        String key = StorageKeys.newKey();
        put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE);

        assertThat(get(uploadUrl(StorageKeys.newKey(), SAMPLE.length, Duration.ofMinutes(5))).status()).isGreaterThanOrEqualTo(400);
        FileStorage.SignedUrl download = storage().signedDownload(key, "x.pdf", Duration.ofMinutes(1));
        assertThat(put(download, SAMPLE).status()).isGreaterThanOrEqualTo(400);
    }

    @Test
    default void downloadingAMissingObjectIsNotFound() {
        HttpResult result = get(storage().signedDownload(StorageKeys.newKey(), "x.pdf", Duration.ofMinutes(1)));

        assertThat(result.status()).isEqualTo(404);
    }

    @Test
    default void anObjectIsNeverOverwritten() {
        String key = StorageKeys.newKey();
        assertThat(put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE).status()).isBetween(200, 299);

        HttpResult second = put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE.clone());

        assertThat(second.status()).isIn(overwriteStatuses());
    }

    @Test
    default void replaceSwapsTheContentOfAnExistingObjectFromInsideTheServer() throws IOException {
        String key = StorageKeys.newKey();
        put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE);
        byte[] cleaned = "conteúdo recodificado".getBytes(StandardCharsets.UTF_8);

        storage().replace(key, cleaned);

        assertThat(storage().stat(key)).hasValueSatisfying(object -> assertThat(object.sizeBytes()).isEqualTo(cleaned.length));
        try (InputStream in = storage().open(key)) {
            assertThat(in.readAllBytes()).isEqualTo(cleaned);
        }
    }

    @Test
    default void putCreatesOrReplacesASmallObjectFromInsideTheServer() throws IOException {
        String key = StorageKeys.newKey();
        storage().put(key, SAMPLE);
        try (InputStream in = storage().open(key)) {
            assertThat(in.readAllBytes()).isEqualTo(SAMPLE);
        }
        byte[] other = "outro conteúdo".getBytes(StandardCharsets.UTF_8);
        storage().put(key, other);
        try (InputStream in = storage().open(key)) {
            assertThat(in.readAllBytes()).isEqualTo(other);
        }
        storage().delete(key);
    }

    @Test
    default void replaceFailsForAnObjectThatDoesNotExist() {
        assertThatThrownBy(() -> storage().replace(StorageKeys.newKey(), SAMPLE)).isInstanceOf(RuntimeException.class);
    }

    @Test
    default void deleteRemovesTheObjectAndIsIdempotent() {
        String key = StorageKeys.newKey();
        put(uploadUrl(key, SAMPLE.length, Duration.ofMinutes(5)), SAMPLE);
        assertThat(storage().stat(key)).isPresent();

        storage().delete(key);
        storage().delete(key);

        assertThat(storage().stat(key)).isEmpty();
        assertThat(get(storage().signedDownload(key, "x.pdf", Duration.ofMinutes(1))).status()).isEqualTo(404);
    }

    @Test
    default void unsafeKeysAndImpossibleSizesAreRefusedWhenSigning() {
        assertThatThrownBy(() -> storage().signedUpload("../fora", 10, PDF, Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage().signedUpload("cliente-joao/extrato.pdf", 10, PDF, Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage().signedUpload(StorageKeys.newKey(), 0, PDF, Duration.ofMinutes(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage().signedUpload(StorageKeys.newKey(), 26L * 1024 * 1024, PDF, Duration.ofMinutes(1)))
                .as("acima de 25 MB").isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage().stat("../../etc/passwd")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    default void storageKeysAreRandomAndNeverContainClientData() {
        String a = StorageKeys.newKey();
        String b = StorageKeys.newKey();

        assertThat(a).isNotEqualTo(b).matches("[0-9a-f]{2}/[0-9a-f]{2}/[0-9a-f-]{36}");
    }
}
