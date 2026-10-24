package br.com.temandei.identity.internal;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Publico: a tela de cadastro pergunta se, agora, so entra quem tem codigo de fundador (para mostrar o campo e o aviso certos). */
@RestController
@RequestMapping("/api/public/cadastro")
class SignupStatusController {

    record Status(boolean exigeCodigoFundador) {
    }

    private final SignupPolicy policy;

    SignupStatusController(SignupPolicy policy) {
        this.policy = policy;
    }

    @GetMapping
    Status status() {
        return new Status(policy.requiresFounderCode());
    }
}
