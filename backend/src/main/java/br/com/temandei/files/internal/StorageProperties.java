package br.com.temandei.files.internal;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Armazenamento de arquivos ({@code temandei.storage.*}). {@code type=local} guarda em disco (desenvolvimento e testes);
 * {@code type=s3} guarda no S3 (producao).
 *
 * @param signingKey   segredo das URLs assinadas do armazenamento LOCAL (minimo 32 caracteres). Com o S3 a assinatura e da AWS
 *                     e esta chave nao e usada, mas continua exigida (um unico perfil de configuracao).
 * @param maxFileBytes tamanho maximo de um arquivo (padrao 25 MB)
 * @param local        pasta do armazenamento local
 * @param s3           bucket e regiao do armazenamento no S3
 */
@Validated
@ConfigurationProperties("temandei.storage")
record StorageProperties(
        @NotBlank @Size(min = 32, message = "temandei.storage.signing-key precisa ter pelo menos 32 caracteres")
        String signingKey,
        @DefaultValue("26214400") long maxFileBytes,
        @Valid @DefaultValue Local local,
        @Valid @DefaultValue S3 s3) {

    record Local(@DefaultValue("./data/files") String root) {
    }

    /**
     * @param bucket    nome do bucket; obrigatorio com {@code type=s3}
     * @param region    regiao do bucket
     * @param keyPrefix prefixo opcional das chaves (so os testes de contrato usam, para nao se misturar com dados reais)
     */
    record S3(@DefaultValue("") String bucket, @DefaultValue("sa-east-1") String region, @DefaultValue("") String keyPrefix) {
    }
}
