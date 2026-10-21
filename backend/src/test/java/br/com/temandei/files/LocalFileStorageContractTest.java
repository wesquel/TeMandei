package br.com.temandei.files;

import java.net.http.HttpResponse;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/** O adaptador local de armazenamento cumprindo o contrato, por HTTP real (as URLs sao as da aplicacao). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class LocalFileStorageContractTest extends PostgresTestBase implements FileStorageContract {

    @LocalServerPort
    int port;
    @Autowired
    FileStorage storage;

    @Override
    public FileStorage storage() {
        return storage;
    }

    @Override
    public HttpResult put(FileStorage.SignedUrl url, byte[] body) {
        String contentType = url.requiredHeaders().getOrDefault("Content-Type", "application/octet-stream");
        ApiClient.Response response = new ApiClient(port).putBytes(url.url().toString(), body, contentType);
        return new HttpResult(response.status(), response.raw() == null ? new byte[0] : response.raw().getBytes(),
                response.headers().map());
    }

    @Override
    public HttpResult get(FileStorage.SignedUrl url) {
        HttpResponse<byte[]> response = new ApiClient(port).getBytes(url.url().toString());
        return new HttpResult(response.statusCode(), response.body(), response.headers().map());
    }

    /** Muda o tamanho assinado na URL: a assinatura deixa de bater. */
    @Override
    public FileStorage.SignedUrl tampered(FileStorage.SignedUrl url) {
        String changed = url.url().toString().replaceAll("size=\\d+", "size=1");
        return new FileStorage.SignedUrl(java.net.URI.create(changed), url.expiresAt(), url.requiredHeaders());
    }
}
