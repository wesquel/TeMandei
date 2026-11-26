package br.com.temandei.billing.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Interruptor dos limites de USUARIOS e de ARMAZENAMENTO por plano (ADR 0040). Padrao: DESLIGADO, ou seja, nenhum plano limita quantos
 * usuarios o escritorio convida nem quanto espaco ele usa; so o limite de clientes ativos vale. Para voltar a limitar, e so ligar
 * {@code temandei.billing.limit-users-and-storage=true} (variavel {@code TEMANDEI_BILLING_LIMIT_USERS_AND_STORAGE}) e reiniciar: a tabela
 * {@code plano} continua com os numeros de cada plano e todo o codigo dos limites segue aqui.
 */
@Component
class BillingLimits {

    private final boolean usersAndStorage;

    BillingLimits(@Value("${temandei.billing.limit-users-and-storage:false}") boolean usersAndStorage) {
        this.usersAndStorage = usersAndStorage;
    }

    /** Verdadeiro so quando os planos limitam usuarios e armazenamento. */
    boolean usersAndStorage() {
        return usersAndStorage;
    }
}
