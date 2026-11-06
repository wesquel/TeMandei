package br.com.temandei.files.internal;

import java.time.Duration;

import software.amazon.awssdk.auth.credentials.AwsCredentialsProvider;
import software.amazon.awssdk.auth.credentials.DefaultCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Clientes do S3, so quando {@code temandei.storage.type=s3}. As credenciais vem da cadeia padrao da AWS: em producao, o papel da maquina
 * (EC2), sem chave guardada; nos testes de contrato, as variaveis de ambiente AWS_*.
 */
@Configuration
@ConditionalOnProperty(name = "temandei.storage.type", havingValue = "s3")
class S3StorageConfig {

    @Bean(destroyMethod = "close")
    AwsCredentialsProvider awsCredentials() {
        return DefaultCredentialsProvider.builder().build();
    }

    @Bean(destroyMethod = "close")
    S3Client s3Client(StorageProperties properties, AwsCredentialsProvider credentials) {
        return S3Client.builder()
                .region(Region.of(properties.s3().region()))
                .credentialsProvider(credentials)
                .httpClientBuilder(UrlConnectionHttpClient.builder()
                        .connectionTimeout(Duration.ofSeconds(3))
                        .socketTimeout(Duration.ofSeconds(60)))
                .build();
    }

    @Bean(destroyMethod = "close")
    S3Presigner s3Presigner(StorageProperties properties, AwsCredentialsProvider credentials) {
        return S3Presigner.builder()
                .region(Region.of(properties.s3().region()))
                .credentialsProvider(credentials)
                .build();
    }
}
