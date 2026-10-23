package br.com.temandei.billing.internal;

import br.com.temandei.identity.AuthenticatedUser;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Assinatura do escritorio: todos consultam (plano, uso, historico); so administradores cuidam do pagamento e trocam de plano. */
@RestController
@RequestMapping("/api/assinatura")
class SubscriptionController {

    record PlanInput(@NotBlank(message = "Escolha o plano.") String plano) {
    }

    record BillingDataInput(@NotBlank(message = "Informe o CPF ou CNPJ.") @Size(max = 30, message = "O CPF ou CNPJ é longo demais.") String documento) {
    }

    record InvoiceLink(String url) {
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

    /** CPF ou CNPJ para a cobranca (o gateway exige para criar o cliente). */
    @PutMapping("/dados-de-cobranca")
    SubscriptionService.SubscriptionView billingData(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody BillingDataInput body) {
        return service.saveBillingData(user, body.documento());
    }

    /** Cria a assinatura no gateway; o primeiro vencimento e o ultimo dia do teste gratis. */
    @PostMapping("/assinar")
    SubscriptionService.SubscriptionView subscribe(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PlanInput body) {
        return service.subscribe(user, body.plano());
    }

    /** Assina de novo depois de cancelar (fica aguardando o pagamento). */
    @PostMapping("/reativar")
    SubscriptionService.SubscriptionView resubscribe(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PlanInput body) {
        return service.resubscribe(user, body.plano());
    }

    /** Endereco da fatura em aberto, no Asaas, para pagar por Pix, boleto ou cartao. */
    @GetMapping("/fatura")
    InvoiceLink invoice(@AuthenticationPrincipal AuthenticatedUser user) {
        return new InvoiceLink(service.invoiceUrl(user));
    }

    /** "Ja paguei": pergunta ao gateway o estado da assinatura agora, sem esperar o webhook. */
    @PostMapping("/atualizar")
    SubscriptionService.SubscriptionView refresh(@AuthenticationPrincipal AuthenticatedUser user) {
        return service.refresh(user);
    }
}
