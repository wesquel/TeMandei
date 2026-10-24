package br.com.temandei.billing.internal;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Publico: os planos como estao na tabela {@code plano}, para a landing mostrar os precos sem copiar numero (uma fonte so). So expoe o que
 * a pagina de precos precisa: nome, preco e limites. A tabela e global (nao tem escritorio), entao nao ha o que vazar.
 */
@RestController
@RequestMapping("/api/public/planos")
class PublicPlansController {

    private final BillingStore store;

    PublicPlansController(BillingStore store) {
        this.store = store;
    }

    @GetMapping
    List<SubscriptionService.PlanView> plans() {
        return store.plans().stream().map(SubscriptionService::planView).toList();
    }
}
