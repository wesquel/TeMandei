package br.com.temandei.identity.internal;

import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Argon2id com memoria de 19 MiB, 2 iteracoes e paralelismo 1 (minimo recomendado pelo OWASP).
 * Requer o Bouncy Castle no classpath.
 */
@Component
class PasswordHasher {

    private final Argon2PasswordEncoder encoder = new Argon2PasswordEncoder(16, 32, 1, 19_456, 2);
    private final String dummyHash = encoder.encode("senha-ficticia-usada-para-igualar-o-tempo");

    String hash(String rawPassword) {
        return encoder.encode(rawPassword);
    }

    boolean matches(String rawPassword, String hash) {
        return encoder.matches(rawPassword, hash);
    }

    /** Gasta o mesmo tempo de uma verificacao real, para nao revelar se o e-mail existe. */
    void burn(String rawPassword) {
        encoder.matches(rawPassword, dummyHash);
    }
}
