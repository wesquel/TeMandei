package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;

import org.junit.jupiter.api.Test;

class CryptoAndPasswordTest {

    private static final String KEY = Base64.getEncoder().encodeToString("dev-key-local-only-32-bytes-xxxx".getBytes(StandardCharsets.UTF_8));

    // ------------------------------------------------------------- Base32
    @Test
    void base32MatchesRfc4648Vectors() {
        assertThat(Base32.encode("f".getBytes(StandardCharsets.US_ASCII))).isEqualTo("MY");
        assertThat(Base32.encode("fo".getBytes(StandardCharsets.US_ASCII))).isEqualTo("MZXQ");
        assertThat(Base32.encode("foobar".getBytes(StandardCharsets.US_ASCII))).isEqualTo("MZXW6YTBOI");
        assertThat(new String(Base32.decode("MZXW6YTBOI"), StandardCharsets.US_ASCII)).isEqualTo("foobar");
        assertThat(new String(Base32.decode("mzxw 6ytb-oi"), StandardCharsets.US_ASCII)).isEqualTo("foobar");
    }

    // ------------------------------------------------------- SecretCipher
    @Test
    void cipherRoundTripsAndNeverRepeatsCiphertext() {
        SecretCipher cipher = new SecretCipher(KEY);
        byte[] secret = "segredo-do-2fa".getBytes(StandardCharsets.UTF_8);

        String first = cipher.encrypt(secret);
        String second = cipher.encrypt(secret);

        assertThat(first).isNotEqualTo(second);
        assertThat(cipher.decrypt(first)).isEqualTo(secret);
        assertThat(first).doesNotContain("segredo");
    }

    @Test
    void cipherRejectsTamperedDataAndWrongKey() {
        SecretCipher cipher = new SecretCipher(KEY);
        byte[] raw = Base64.getDecoder().decode(cipher.encrypt("abc".getBytes(StandardCharsets.UTF_8)));
        raw[raw.length - 1] ^= 0x01;
        String tampered = Base64.getEncoder().encodeToString(raw);
        assertThatThrownBy(() -> cipher.decrypt(tampered)).isInstanceOf(IllegalStateException.class);

        String otherKey = Base64.getEncoder().encodeToString("another-key-local-32-bytes-yyyyy".getBytes(StandardCharsets.UTF_8));
        String encrypted = cipher.encrypt("abc".getBytes(StandardCharsets.UTF_8));
        assertThatThrownBy(() -> new SecretCipher(otherKey).decrypt(encrypted))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void cipherRequires32ByteKey() {
        String shortKey = Base64.getEncoder().encodeToString("curta".getBytes(StandardCharsets.UTF_8));
        assertThatThrownBy(() -> new SecretCipher(shortKey))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("32 bytes");
    }

    // ----------------------------------------------------- PasswordHasher
    @Test
    void argon2idHashesVerifiesAndSalts() {
        PasswordHasher hasher = new PasswordHasher();
        String hash = hasher.hash("uma senha boa 123");

        assertThat(hash).startsWith("$argon2id$").contains("m=19456,t=2,p=1");
        assertThat(hasher.matches("uma senha boa 123", hash)).isTrue();
        assertThat(hasher.matches("outra senha", hash)).isFalse();
        assertThat(hasher.hash("uma senha boa 123")).isNotEqualTo(hash);
    }

    // ------------------------------------------------------ PasswordPolicy
    @Test
    void policyAcceptsGoodPasswordsAndExplainsRejections() {
        assertThat(PasswordPolicy.check("Cafe-com-leite-2026", "ana@escritorio.com.br")).isEmpty();
        assertThat(PasswordPolicy.check("curta", "a@b.com")).hasValueSatisfying(m -> assertThat(m).contains("10 caracteres"));
        assertThat(PasswordPolicy.check("1234567890", "a@b.com")).hasValueSatisfying(m -> assertThat(m).contains("comum"));
        assertThat(PasswordPolicy.check("aaaaaaaaaaaa", "a@b.com")).hasValueSatisfying(m -> assertThat(m).contains("comum"));
        assertThat(PasswordPolicy.check("ana.souza-2026", "ana.souza@x.com")).hasValueSatisfying(m -> assertThat(m).contains("e-mail"));
        assertThat(PasswordPolicy.check("x".repeat(129), "a@b.com")).hasValueSatisfying(m -> assertThat(m).contains("128"));
    }

    // ------------------------------------------------------ RecoveryCodes
    @Test
    void recoveryCodesAreUniqueFormattedAndHashedIgnoringCaseAndDashes() {
        List<String> codes = RecoveryCodes.generate();
        assertThat(codes).hasSize(8).doesNotHaveDuplicates().allMatch(c -> c.matches("[A-Z2-9]{5}-[A-Z2-9]{5}"));

        String code = codes.getFirst();
        assertThat(RecoveryCodes.looksLikeRecoveryCode(code)).isTrue();
        assertThat(RecoveryCodes.hash(code)).isEqualTo(RecoveryCodes.hash(code.toLowerCase().replace("-", " ")));
        assertThat(RecoveryCodes.hash(code)).isNotEqualTo(RecoveryCodes.hash(codes.get(1))).hasSize(64);
        assertThat(RecoveryCodes.looksLikeRecoveryCode("123456")).isFalse();
    }
}
