package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class TaxIdTest {

    @Test
    void normalizesPunctuationAndCase() {
        assertThat(TaxId.normalize("11.222.333/0001-81")).isEqualTo("11222333000181");
        assertThat(TaxId.normalize(" 529.982.247-25 ")).isEqualTo("52998224725");
        assertThat(TaxId.normalize("ab.cde.fgh/0001-00")).isEqualTo("ABCDEFGH000100");
        assertThat(TaxId.normalize(null)).isEmpty();
    }

    @Test
    void acceptsValidCpfAndCnpj() {
        assertThat(TaxId.valid("52998224725")).isTrue();
        assertThat(TaxId.valid("11222333000181")).isTrue();
        assertThat(TaxId.valid("11444777000161")).isTrue();
    }

    @Test
    void refusesWrongDigitsWrongLengthRepeatedDigitsAndLettersInACpf() {
        assertThat(TaxId.valid("52998224726")).isFalse();
        assertThat(TaxId.valid("11222333000182")).isFalse();
        assertThat(TaxId.valid("11111111111")).isFalse();
        assertThat(TaxId.valid("00000000000000")).isFalse();
        assertThat(TaxId.valid("1234567890")).isFalse();
        assertThat(TaxId.valid("")).isFalse();
        assertThat(TaxId.valid("5299822472A")).isFalse();
    }

    @Test
    void acceptsTheAlphanumericCnpjWithTheOfficialCheckDigits() {
        // 12.ABC.345/01DE-35: exemplo da documentacao oficial do CNPJ alfanumerico
        assertThat(TaxId.valid("12ABC34501DE35")).isTrue();
        assertThat(TaxId.valid("12ABC34501DE36")).isFalse();
        // as letras so valem nas 12 primeiras posicoes: os dois digitos verificadores sao numeros
        assertThat(TaxId.valid("12ABC34501DEA5")).isFalse();
    }

    @Test
    void formatsForDisplay() {
        assertThat(TaxId.format("52998224725")).isEqualTo("529.982.247-25");
        assertThat(TaxId.format("11222333000181")).isEqualTo("11.222.333/0001-81");
        assertThat(TaxId.format("12ABC34501DE35")).isEqualTo("12.ABC.345/01DE-35");
        assertThat(TaxId.format(null)).isNull();
    }
}
