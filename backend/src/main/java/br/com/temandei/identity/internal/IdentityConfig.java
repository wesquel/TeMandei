package br.com.temandei.identity.internal;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(IdentityProperties.class)
class IdentityConfig {

    /** Envio dos e-mails da conta fora da thread da requisicao (os testes ligam o modo sincrono para ser deterministico). */
    @Bean(name = "accountMailExecutor", destroyMethod = "")
    java.util.concurrent.Executor accountMailExecutor(
            @org.springframework.beans.factory.annotation.Value("${temandei.identity.async-mail:true}") boolean async) {
        return async ? java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor() : Runnable::run;
    }

    @Bean
    SecretCipher secretCipher(IdentityProperties properties) {
        return new SecretCipher(properties.totpEncryptionKey());
    }
}
