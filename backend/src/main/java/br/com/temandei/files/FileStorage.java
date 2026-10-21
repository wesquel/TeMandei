package br.com.temandei.files;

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

    /**
     * URL para ver o arquivo no navegador, sem baixar (exibicao inline). Quem chama escolhe os tipos que o navegador
     * mostra com seguranca (PDF e imagens ja inspecionados); o tipo informado e o que o navegador recebe, com nosniff.
     */
    SignedUrl signedView(String key, String fileName, String contentType, Duration validity);

    Optional<StoredObject> stat(String key);

    InputStream open(String key);

    /**
     * Troca o conteudo de um arquivo que ja existe, de dentro do servidor (por exemplo, a foto recodificada sem
     * EXIF). Nao passa por URL assinada. Falha se a chave nao existir.
     */
    void replace(String key, byte[] content);

    /**
     * Grava um objeto pequeno que ja esta na memoria do servidor (por exemplo, o logo do escritorio), criando-o ou
     * trocando o que existe. Arquivos dos clientes nunca passam por aqui: eles sobem por URL assinada.
     */
    void put(String key, byte[] content);

    void delete(String key);

    record SignedUrl(URI url, Instant expiresAt, Map<String, String> requiredHeaders) {
    }

    record StoredObject(String key, long sizeBytes, Instant lastModified) {
    }
}
