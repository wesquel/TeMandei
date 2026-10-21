package br.com.temandei.billing.internal;

import br.com.temandei.identity.AuthenticatedUser;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Assinatura do escritorio: todos consultam (plano, uso, historico); so administradores trocam de plano ou assinam de novo. */
@RestController
@RequestMapping("/api/assinatura")
class SubscriptionController {

    record PlanInput(@NotBlank(message = "Escolha o plano.") String plano) {
    }

    private final SubscriptionService service;

    SubscriptionController(SubscriptionService service) {
        this.service = service;
    }

    @GetMapping
    SubscriptionService.SubscriptionView get(@AuthenticationPrincipal AuthenticatedUser user) {
        return service.view(user);
    }

    @PostMapping("/plano")
    SubscriptionService.SubscriptionView changePlan(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PlanInput body) {
        return service.changePlan(user, body.plano());
    }

    /** Assina de novo depois de cancelar (fica aguardando o pagamento). */
    @PostMapping("/reativar")
    SubscriptionService.SubscriptionView resubscribe(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PlanInput body) {
        return service.resubscribe(user, body.plano());
    }
}
