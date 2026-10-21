package br.com.temandei.shared.time;

import java.time.Clock;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Todo codigo que precisa da hora injeta {@link Clock}; nada chama {@code Instant.now()} direto.
 * Os testes de lembrete substituem este bean por um relogio controlavel.
 */
@Configuration
class ClockConfig {

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }
}
