package br.com.temandei.requests.internal;

import java.util.List;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.shared.tenant.TenantContext;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** O checklist dos tres primeiros passos, para a tela inicial. Qualquer usuario do escritorio consulta. */
@RestController
@RequestMapping("/api/onboarding")
class OnboardingController {

    record StepView(int numero, String codigo, boolean feito) {
    }

    record ChecklistView(List<StepView> passos, boolean completo, int proximoPasso) {
    }

    private final OnboardingService service;
    private final TransactionTemplate tx;

    OnboardingController(OnboardingService service, PlatformTransactionManager txManager) {
        this.service = service;
        this.tx = new TransactionTemplate(txManager);
    }

    @GetMapping
    ChecklistView get(@AuthenticationPrincipal AuthenticatedUser user) {
        OnboardingService.Checklist checklist = TenantContext.callWith(TenantContext.Scope.ofEscritorio(user.escritorioId()),
                () -> tx.execute(status -> service.checklist(user.escritorioId())));
        return new ChecklistView(checklist.steps().stream().map(s -> new StepView(s.number(), s.code(), s.done())).toList(),
                checklist.complete(), checklist.nextStep());
    }
}
