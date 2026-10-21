package br.com.temandei.clients.internal;

import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Telefones em E.164 ({@code +5511912345678}), o formato que o WhatsApp exige. Numeros digitados sem codigo de
 * pais sao tratados como brasileiros: DDD + 8 ou 9 digitos (10 ou 11 digitos no total).
 */
final class PhoneNumbers {

    private static final Pattern E164 = Pattern.compile("^\\+[1-9]\\d{7,14}$");

    private PhoneNumbers() {
    }

    /**
     * @return o numero normalizado, ou vazio se nada foi informado
     * @throws IllegalArgumentException se foi informado algo que nao e um telefone valido
     */
    static Optional<String> normalize(String raw) {
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        String text = raw.trim();
        boolean international = text.startsWith("+") || text.startsWith("00");
        String digits = text.replaceAll("\\D", "");
        if (text.startsWith("00")) {
            digits = digits.substring(2);
        }
        String candidate;
        if (international) {
            candidate = "+" + digits;
        } else if (digits.length() == 10 || digits.length() == 11) {
            candidate = "+55" + digits;
        } else if ((digits.length() == 12 || digits.length() == 13) && digits.startsWith("55")) {
            candidate = "+" + digits;
        } else {
            throw new IllegalArgumentException("Telefone inválido: " + raw);
        }
        if (!E164.matcher(candidate).matches()) {
            throw new IllegalArgumentException("Telefone inválido: " + raw);
        }
        return Optional.of(candidate);
    }
}
