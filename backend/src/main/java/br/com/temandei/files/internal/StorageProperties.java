package br.com.temandei.files.internal;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Armazenamento de arquivos ({@code temandei.storage.*}).
 *
 * @param signingKey   segredo das URLs assinadas do armazenamento local (minimo 32 caracteres). Em producao o
 *                     armazenamento e o S3 e esta chave nao e usada.
 * @param maxFileBytes tamanho maximo de um arquivo (padrao 25 MB)
 * @param local        pasta do armazenamento local
 */
@Validated
@ConfigurationProperties("temandei.storage")
record StorageProperties(
        @NotBlank @Size(min = 32, message = "temandei.storage.signing-key precisa ter pelo menos 32 caracteres")
        String signingKey,
        @DefaultValue("26214400") long maxFileBytes,
        @Valid @DefaultValue Local local) {

    record Local(@DefaultValue("./data/files") String root) {
    }
}
