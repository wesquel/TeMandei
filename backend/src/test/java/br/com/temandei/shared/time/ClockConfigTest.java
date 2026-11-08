package br.com.temandei.shared.time;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class ClockConfigTest {

    @Test
    void semDeslocamentoUsaORelogioDoSistema() {
        Clock clock = ClockConfig.clockFor(new MockEnvironment());
        assertThat(Duration.between(Instant.now(), clock.instant()).abs()).isLessThan(Duration.ofSeconds(2));
    }

    @Test
    void comDeslocamentoAdiantaORelogio() {
        Clock clock = ClockConfig.clockFor(new MockEnvironment().withProperty("temandei.dev.clock-offset", "PT52H"));
        Duration shift = Duration.between(Instant.now(), clock.instant());
        assertThat(shift).isBetween(Duration.ofHours(52).minusSeconds(2), Duration.ofHours(52).plusSeconds(2));
    }

    @Test
    void emProducaoORelogioAdiantadoEhRecusado() {
        MockEnvironment prod = new MockEnvironment().withProperty("temandei.dev.clock-offset", "PT1H");
        prod.setActiveProfiles("prod");
        assertThatThrownBy(() -> ClockConfig.clockFor(prod)).isInstanceOf(IllegalStateException.class).hasMessageContaining("producao");
    }

    @Test
    void duracaoInvalidaEhRecusada() {
        assertThatThrownBy(() -> ClockConfig.clockFor(new MockEnvironment().withProperty("temandei.dev.clock-offset", "amanha")))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("ISO-8601");
    }
}
