package br.com.temandei.billing.internal;

import java.time.Instant;

/**
 * O desconto de uma assinatura (hoje, o de fundador): um percentual sobre o preco de tabela, por tempo limitado. {@code until} vazio quer
 * dizer que o relogio ainda nao comecou (a contagem parte da primeira cobranca): o desconto vale. Depois de {@code until} o preco volta
 * ao da tabela, sem ninguem precisar mexer em nada na hora de calcular (o Asaas e atualizado a parte, antes de o desconto acabar).
 */
record Discount(int percent, Instant until) {

    static final Discount NONE = new Discount(0, null);

    boolean active(Instant now) {
        return percent > 0 && (until == null || now.isBefore(until));
    }

    /** O preco que vale agora, em centavos, arredondado para o centavo mais proximo. */
    int apply(int tableCents, Instant now) {
        return active(now) ? (int) ((tableCents * (100L - percent) + 50) / 100) : tableCents;
    }
}
