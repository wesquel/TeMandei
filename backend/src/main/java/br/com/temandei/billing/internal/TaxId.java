package br.com.temandei.billing.internal;

import java.util.Locale;

/**
 * CPF e CNPJ de cobranca: o Asaas exige o documento para criar o cliente. Aceita com ou sem pontuacao e confere os digitos
 * verificadores. O CNPJ tambem pode ser alfanumerico (os 12 primeiros caracteres aceitam letras, regra oficial a partir de 2026):
 * o calculo e o mesmo, com o valor de cada caractere igual ao codigo ASCII menos 48.
 */
final class TaxId {

    private static final int[] CNPJ_FIRST = {5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2};
    private static final int[] CNPJ_SECOND = {6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2};

    private TaxId() {
    }

    /** So letras e numeros, em maiusculas; nulo vira vazio. */
    static String normalize(String text) {
        return text == null ? "" : text.replaceAll("[^0-9A-Za-z]", "").toUpperCase(Locale.ROOT);
    }

    static boolean valid(String normalized) {
        if (normalized.length() == 11) {
            return validCpf(normalized);
        }
        return normalized.length() == 14 && validCnpj(normalized);
    }

    static String format(String normalized) {
        if (normalized == null) {
            return null;
        }
        if (normalized.length() == 11) {
            return normalized.substring(0, 3) + "." + normalized.substring(3, 6) + "." + normalized.substring(6, 9) + "-" + normalized.substring(9);
        }
        if (normalized.length() == 14) {
            return normalized.substring(0, 2) + "." + normalized.substring(2, 5) + "." + normalized.substring(5, 8) + "/"
                    + normalized.substring(8, 12) + "-" + normalized.substring(12);
        }
        return normalized;
    }

    private static boolean validCpf(String cpf) {
        if (!cpf.chars().allMatch(c -> c >= '0' && c <= '9') || allSame(cpf)) {
            return false;
        }
        return digit(cpf, 9, 10) == cpf.charAt(9) - '0' && digit(cpf, 10, 11) == cpf.charAt(10) - '0';
    }

    private static int digit(String cpf, int length, int firstWeight) {
        int sum = 0;
        for (int i = 0; i < length; i++) {
            sum += (cpf.charAt(i) - '0') * (firstWeight - i);
        }
        int rest = (sum * 10) % 11;
        return rest == 10 ? 0 : rest;
    }

    private static boolean validCnpj(String cnpj) {
        for (int i = 0; i < 12; i++) {
            char c = cnpj.charAt(i);
            if (!(c >= '0' && c <= '9' || c >= 'A' && c <= 'Z')) {
                return false;
            }
        }
        if (!Character.isDigit(cnpj.charAt(12)) || !Character.isDigit(cnpj.charAt(13)) || allSame(cnpj)) {
            return false;
        }
        return check(cnpj, CNPJ_FIRST) == cnpj.charAt(12) - '0' && check(cnpj, CNPJ_SECOND) == cnpj.charAt(13) - '0';
    }

    private static int check(String cnpj, int[] weights) {
        int sum = 0;
        for (int i = 0; i < weights.length; i++) {
            sum += (cnpj.charAt(i) - '0') * weights[i];
        }
        int rest = sum % 11;
        return rest < 2 ? 0 : 11 - rest;
    }

    private static boolean allSame(String text) {
        return text.chars().distinct().count() == 1;
    }
}
