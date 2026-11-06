package br.com.temandei.files.internal;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import br.com.temandei.files.FileStorage;
import br.com.temandei.files.FileStorageContract;

import software.amazon.awssdk.auth.credentials.DefaultCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectsRequest;
import software.amazon.awssdk.services.s3.model.ObjectIdentifier;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * O adaptador do S3 cumprindo o MESMO contrato do adaptador local, contra o S3 DE VERDADE (e nao contra um simulador: o que importa e como a
 * AWS responde a 403, 404 e 412). So roda quando {@code TEMANDEI_S3_TEST_BUCKET} esta definida, para o CI nao depender da AWS. Cada execucao
 * usa um prefixo proprio ({@code __testes-de-contrato__/<id>/}) e apaga tudo no fim, inclusive as versoes.
 * <p>
 * Como rodar (as credenciais vem do ambiente; o perfil de SSO se exporta com {@code aws configure export-credentials --format env}):
 * <pre>TEMANDEI_S3_TEST_BUCKET=temandei-arquivos-079131596920 mvn -f backend/pom.xml test -Dtest=S3FileStorageContractTest</pre>
 */
@EnabledIfEnvironmentVariable(named = "TEMANDEI_S3_TEST_BUCKET", matches = ".+")
class S3FileStorageContractTest implements FileStorageContract {

    private static final String BUCKET = System.getenv("TEMANDEI_S3_TEST_BUCKET");
    private static final String REGION = System.getenv().getOrDefault("TEMANDEI_S3_TEST_REGION", "sa-east-1");
    private static final String PREFIX = "__testes-de-contrato__/" + UUID.randomUUID() + "/";
    private static final Pattern SIGNATURE = Pattern.compile("(X-Amz-Signature=)([0-9a-f])");

    private static S3Client client;
    private static S3Presigner presigner;
    private static S3FileStorage storage;
    private static final HttpClient HTTP = HttpClient.newHttpClient();

    @BeforeAll
    static void setUp() {
        var credentials = DefaultCredentialsProvider.builder().build();
        client = S3Client.builder().region(Region.of(REGION)).credentialsProvider(credentials).build();
        presigner = S3Presigner.builder().region(Region.of(REGION)).credentialsProvider(credentials).build();
        storage = new S3FileStorage(new StorageProperties("x".repeat(32), 25L * 1024 * 1024, new StorageProperties.Local("./data/files"),
                new StorageProperties.S3(BUCKET, REGION, PREFIX)), client, presigner);
    }

    /** Apaga tudo o que o teste criou, versoes e marcadores de exclusao incluidos (o bucket e versionado). */
    @AfterAll
    static void cleanUp() {
        List<ObjectIdentifier> everything = new ArrayList<>();
        client.listObjectVersionsPaginator(b -> b.bucket(BUCKET).prefix(PREFIX)).forEach(page -> {
            page.versions().forEach(v -> everything.add(ObjectIdentifier.builder().key(v.key()).versionId(v.versionId()).build()));
            page.deleteMarkers().forEach(m -> everything.add(ObjectIdentifier.builder().key(m.key()).versionId(m.versionId()).build()));
        });
        for (int from = 0; from < everything.size(); from += 1000) {
            List<ObjectIdentifier> batch = everything.subList(from, Math.min(from + 1000, everything.size()));
            client.deleteObjects(DeleteObjectsRequest.builder().bucket(BUCKET).delete(d -> d.objects(batch)).build());
        }
        presigner.close();
        client.close();
    }

    @Override
    public FileStorage storage() {
        return storage;
    }

    @Override
    public HttpResult put(FileStorage.SignedUrl url, byte[] body) {
        HttpRequest.Builder request = HttpRequest.newBuilder(url.url()).PUT(HttpRequest.BodyPublishers.ofByteArray(body));
        url.requiredHeaders().forEach(request::header);
        return send(request.build());
    }

    @Override
    public HttpResult get(FileStorage.SignedUrl url) {
        return send(HttpRequest.newBuilder(url.url()).GET().build());
    }

    /** Muda um caractere da assinatura: a AWS recusa com 403. */
    @Override
    public FileStorage.SignedUrl tampered(FileStorage.SignedUrl url) {
        Matcher m = SIGNATURE.matcher(url.url().toString());
        String changed = m.replaceFirst(r -> r.group(1) + (r.group(2).equals("a") ? "b" : "a"));
        return new FileStorage.SignedUrl(URI.create(changed), url.expiresAt(), url.requiredHeaders());
    }

    /** O S3 nao acrescenta nosniff: o tipo e a disposicao ja vao forcados dentro da URL assinada. */
    @Override
    public boolean addsNosniff() {
        return false;
    }

    /** {@code If-None-Match: *}: o segundo envio para a mesma chave recebe 412 (precondicao falhou). */
    @Override
    public List<Integer> overwriteStatuses() {
        return List.of(409, 412);
    }

    /** Trocar "inline" por "attachment" mexe no que foi assinado: a AWS recusa. */
    @Override
    public FileStorage.SignedUrl viewTurnedIntoDownload(FileStorage.SignedUrl view) {
        return new FileStorage.SignedUrl(URI.create(view.url().toString().replace("inline", "attachment")), view.expiresAt(),
                view.requiredHeaders());
    }

    private static HttpResult send(HttpRequest request) {
        try {
            // HTTP/1.1 e um cliente novo por requisicao (como um navegador falando com o S3): sem reaproveitar conexao depois de uma resposta de erro
            HttpClient fresh = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
            HttpResponse<byte[]> response = fresh.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() >= 400 && System.getenv("TEMANDEI_S3_TEST_VERBOSE") != null) {
                // o corpo do erro da AWS diz o motivo exato (SignatureDoesNotMatch, AccessDenied, NoSuchKey...)
                System.out.println("[S3] " + request.method() + " " + request.uri().getRawPath() + " -> " + response.statusCode() + " "
                        + new String(response.body(), java.nio.charset.StandardCharsets.UTF_8).replaceAll("\\s+", " "));
            }
            return new HttpResult(response.statusCode(), response.body(), response.headers().map());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }
}
