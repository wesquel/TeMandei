package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.OptionalLong;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TotpTest {

    /** Segredo do apendice B do RFC 6238 (SHA-1). */
    private static final byte[] RFC_SECRET = "12345678901234567890".getBytes(StandardCharsets.US_ASCII);

    @ParameterizedTest(name = "T={0} -> {1}")
    @CsvSource({
            "59,          94287082",
            "1111111109,  07081804",
            "1111111111,  14050471",
            "1234567890,  89005924",
            "2000000000,  69279037",
            "20000000000, 65353130"})
    void matchesRfc6238TestVectors(long seconds, String expected) {
        long step = Totp.stepAt(Instant.ofEpochSecond(seconds));
        assertThat(Totp.code(RFC_SECRET, step, 8)).isEqualTo(expected);
    }

    @Test
    void acceptsCurrentAndNeighbouringStepsOnly() {
        Instant now = Instant.ofEpochSecond(1_700_000_000L);
        long step = Totp.stepAt(now);

        assertThat(Totp.verify(RFC_SECRET, Totp.code(RFC_SECRET, step), now, null)).hasValue(step);
        assertThat(Totp.verify(RFC_SECRET, Totp.code(RFC_SECRET, step - 1), now, null)).hasValue(step - 1);
        assertThat(Totp.verify(RFC_SECRET, Totp.code(RFC_SECRET, step + 1), now, null)).hasValue(step + 1);
        assertThat(Totp.verify(RFC_SECRET, Totp.code(RFC_SECRET, step - 2), now, null)).isEmpty();
        assertThat(Totp.verify(RFC_SECRET, Totp.code(RFC_SECRET, step + 2), now, null)).isEmpty();
    }

    @Test
    void rejectsReuseOfAnAlreadyUsedStep() {
        Instant now = Instant.ofEpochSecond(1_700_000_000L);
        long step = Totp.stepAt(now);
        String code = Totp.code(RFC_SECRET, step);

        OptionalLong first = Totp.verify(RFC_SECRET, code, now, null);
        assertThat(first).hasValue(step);
        assertThat(Totp.verify(RFC_SECRET, code, now, first.getAsLong())).isEmpty();
        // O codigo do passo seguinte continua valido depois do uso do anterior.
        assertThat(Totp.verify(RFC_SECRET, Totp.code(RFC_SECRET, step + 1), now, first.getAsLong()))
                .hasValue(step + 1);
    }

    @Test
    void rejectsMalformedCodes() {
        Instant now = Instant.ofEpochSecond(1_700_000_000L);
        assertThat(Totp.verify(RFC_SECRET, null, now, null)).isEmpty();
        assertThat(Totp.verify(RFC_SECRET, "12345", now, null)).isEmpty();
        assertThat(Totp.verify(RFC_SECRET, "abcdef", now, null)).isEmpty();
        assertThat(Totp.verify(RFC_SECRET, "1234567", now, null)).isEmpty();
    }

    @Test
    void buildsOtpauthUriForAuthenticatorApps() {
        String uri = Totp.otpauthUri("TeMandei", "ana@escritorio.com.br", "JBSWY3DPEHPK3PXP");
        assertThat(uri).startsWith("otpauth://totp/TeMandei:ana%40escritorio.com.br?secret=JBSWY3DPEHPK3PXP")
                .contains("issuer=TeMandei").contains("digits=6").contains("period=30");
    }

    @Test
    void generatedSecretsAreRandomAndDecodable() {
        String a = Totp.newSecret();
        String b = Totp.newSecret();
        assertThat(a).isNotEqualTo(b).hasSize(32).matches("[A-Z2-7]+");
        assertThat(Base32.decode(a)).hasSize(20);
    }
}
