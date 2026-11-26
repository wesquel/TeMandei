package br.com.temandei.billing.internal;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Publico: os planos como estao na tabela {@code plano}, para a landing mostrar os precos sem copiar numero (uma fonte so). So expoe o que
 * a pagina de precos precisa: nome, preco e limites (usuarios e armazenamento vem nulos enquanto os planos nao os limitam, ADR 0040). A tabela e global (nao tem escritorio), entao nao ha o que vazar.
 */
@RestController
@RequestMapping("/api/public/planos")
class PublicPlansController {

    private final BillingStore store;
    private final BillingLimits limits;

    PublicPlansController(BillingStore store, BillingLimits limits) {
        this.store = store;
        this.limits = limits;
    }

    @GetMapping
    List<SubscriptionService.PlanView> plans() {
        return store.plans().stream().map(plan -> SubscriptionService.planView(plan, limits.usersAndStorage())).toList();
    }
}
