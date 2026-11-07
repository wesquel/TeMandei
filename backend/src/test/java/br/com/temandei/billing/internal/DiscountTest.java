package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;

import org.junit.jupiter.api.Test;

/** A conta do desconto de fundador: percentual sobre o preco de tabela, por tempo limitado, com o relogio so depois da primeira cobranca. */
class DiscountTest {

    private static final Instant NOW = Instant.parse("2026-11-10T12:00:00Z");

    @Test
    void fiftyPercentOffTheThreePlansOfTheTable() {
        Discount half = new Discount(50, null);
        assertThat(half.apply(4900, NOW)).isEqualTo(2450);
        assertThat(half.apply(9900, NOW)).isEqualTo(4950);
        assertThat(half.apply(19900, NOW)).isEqualTo(9950);
    }

    @Test
    void roundsToTheNearestCent() {
        assertThat(new Discount(50, null).apply(4901, NOW)).isEqualTo(2451); // 2450,5 -> 2451
        assertThat(new Discount(30, null).apply(4900, NOW)).isEqualTo(3430);
    }

    @Test
    void clockNotStartedYetMeansTheDiscountApplies() {
        assertThat(new Discount(50, null).active(NOW)).isTrue();
    }

    @Test
    void appliesUntilTheEndDateAndThenTheTablePriceReturns() {
        Instant end = Instant.parse("2027-11-10T03:00:00Z");
        Discount discount = new Discount(50, end);
        assertThat(discount.active(end.minusSeconds(1))).isTrue();
        assertThat(discount.apply(9900, end.minusSeconds(1))).isEqualTo(4950);
        assertThat(discount.active(end)).isFalse();
        assertThat(discount.apply(9900, end)).isEqualTo(9900);
    }

    @Test
    void noDiscountLeavesTheTablePrice() {
        assertThat(Discount.NONE.active(NOW)).isFalse();
        assertThat(Discount.NONE.apply(9900, NOW)).isEqualTo(9900);
        assertThat(new Discount(0, null).apply(9900, NOW)).isEqualTo(9900);
    }
}
