package br.com.coleta.identity.internal;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(IdentityProperties.class)
class IdentityConfig {

    @Bean
    SecretCipher secretCipher(IdentityProperties properties) {
        return new SecretCipher(properties.totpEncryptionKey());
    }
}
