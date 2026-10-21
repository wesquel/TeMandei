package br.com.temandei.identity.internal;

import java.time.Duration;

import jakarta.validation.constraints.NotBlank;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Configuracao do modulo de identidade (prefixo {@code temandei.identity}).
 *
 * @param totpEncryptionKey chave AES-256 em base64 (32 bytes) que cifra o segredo do 2FA no banco.
 *                          Em producao vem do SSM Parameter Store; nunca vai para o git.
 */
@Validated
@ConfigurationProperties("temandei.identity")
record IdentityProperties(
        @NotBlank String totpEncryptionKey,
        @DefaultValue("TeMandei") String totpIssuer,
        @DefaultValue("12h") Duration sessionMaxAge,
        @DefaultValue("5") int lockoutThreshold,
        @DefaultValue("30m") Duration lockoutMax) {
}
