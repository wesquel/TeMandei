package br.com.temandei.identity.internal;

import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/** Regras minimas de senha. As mensagens sao exibidas ao usuario. */
final class PasswordPolicy {

    static final int MIN_LENGTH = 10;
    static final int MAX_LENGTH = 128;
    private static final Set<String> COMMON = Set.of(
            "1234567890", "12345678910", "0123456789", "senha12345", "senha123456", "password12", "password123",
            "qwertyuiop", "1q2w3e4r5t", "abcdefghij", "contabilidade", "contabilidade123", "mudar12345");

    private PasswordPolicy() {
    }

    /** @return a mensagem de erro, ou vazio se a senha e aceitavel */
    static Optional<String> check(String password, String email) {
        if (password == null || password.length() < MIN_LENGTH) {
            return Optional.of("A senha precisa ter pelo menos " + MIN_LENGTH + " caracteres.");
        }
        if (password.length() > MAX_LENGTH) {
            return Optional.of("A senha pode ter no máximo " + MAX_LENGTH + " caracteres.");
        }
        String lower = password.toLowerCase(Locale.ROOT);
        if (COMMON.contains(lower) || password.chars().distinct().count() < 4) {
            return Optional.of("Essa senha é muito comum. Escolha outra.");
        }
        if (email != null) {
            String normalized = email.toLowerCase(Locale.ROOT);
            String local = normalized.split("@")[0];
            if (lower.equals(normalized) || (local.length() >= 6 && lower.contains(local))) {
                return Optional.of("A senha não pode conter o seu e-mail.");
            }
        }
        return Optional.empty();
    }
}
