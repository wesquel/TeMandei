package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** O armazenamento e um limite "mole" (ADR 0039): so e ACIMA passando de 150% do plano; clientes e usuarios continuam com 110%. */
class StorageMeterTest {

    private static final long GB = 1024L * 1024L * 1024L;

    @Test
    void armazenamentoSoFicaAcimaPassandoDe150PorCento() {
        long plano = 5 * GB;
        assertThat(SubscriptionService.meterStorage(plano * 79 / 100, plano).nivel()).isEqualTo("OK");
        assertThat(SubscriptionService.meterStorage(plano * 80 / 100, plano).nivel()).isEqualTo("AVISO");
        assertThat(SubscriptionService.meterStorage(plano, plano).nivel()).isEqualTo("NO_LIMITE");
        assertThat(SubscriptionService.meterStorage(plano * 140 / 100, plano).nivel()).as("110% a 150%: so um aviso, ninguem e barrado").isEqualTo("NO_LIMITE");
        assertThat(SubscriptionService.meterStorage(plano * 150 / 100, plano).nivel()).isEqualTo("NO_LIMITE");
        assertThat(SubscriptionService.meterStorage(plano * 151 / 100, plano).nivel()).isEqualTo("ACIMA");
    }

    @Test
    void clientesEUsuariosContinuamComATolerancia() {
        assertThat(SubscriptionService.meter(50, 50).nivel()).isEqualTo("NO_LIMITE");
        assertThat(SubscriptionService.meter(55, 50).nivel()).isEqualTo("NO_LIMITE");
        assertThat(SubscriptionService.meter(56, 50).nivel()).isEqualTo("ACIMA");
    }

    @Test
    void oTetoEmBytes() {
        assertThat(UsageService.storageCeiling(1024L * 1024L)).isEqualTo(1572864L); // 1 MB do plano de teste: teto de 1,5 MB
    }
}
