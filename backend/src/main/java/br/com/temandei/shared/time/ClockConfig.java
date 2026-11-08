package br.com.temandei.shared.time;

import java.time.Clock;
import java.time.Duration;
import java.time.format.DateTimeParseException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;

/**
 * Todo codigo que precisa da hora injeta {@link Clock}; nada chama {@code Instant.now()} direto.
 * Os testes de lembrete substituem este bean por um relogio controlavel.
 * <p>
 * So para desenvolvimento: {@code temandei.dev.clock-offset} (duracao ISO-8601, por exemplo {@code PT52H}) adianta o relogio da
 * aplicacao, para ver os lembretes automaticos sairem num fim de semana ou de madrugada (gravar o video de tutorial, mostrar o
 * produto). A aplicacao recusa subir com isso no perfil {@code prod}.
 */
@Configuration
class ClockConfig {

    private static final Logger log = LoggerFactory.getLogger(ClockConfig.class);

    @Bean
    Clock clock(Environment environment) {
        return clockFor(environment);
    }

    static Clock clockFor(Environment environment) {
        String raw = environment.getProperty("temandei.dev.clock-offset", "").trim();
        if (raw.isEmpty()) {
            return Clock.systemUTC();
        }
        if (environment.acceptsProfiles(Profiles.of("prod"))) {
            throw new IllegalStateException("temandei.dev.clock-offset nao pode ser usado em producao.");
        }
        Duration offset;
        try {
            offset = Duration.parse(raw);
        } catch (DateTimeParseException e) {
            throw new IllegalStateException("temandei.dev.clock-offset deve ser uma duracao ISO-8601, como PT52H: " + raw, e);
        }
        log.warn("RELOGIO ADIANTADO em {} (temandei.dev.clock-offset): so para desenvolvimento, nunca em producao.", offset);
        return Clock.offset(Clock.systemUTC(), offset);
    }
}
