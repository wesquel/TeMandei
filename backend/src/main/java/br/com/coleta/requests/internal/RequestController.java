package br.com.coleta.requests.internal;

import java.util.UUID;

import br.com.coleta.identity.AuthenticatedUser;

import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Solicitacoes no painel do escritorio (administradores e colaboradores). */
@RestController
@RequestMapping("/api/solicitacoes")
class RequestController {

    private final RequestService service;

    RequestController(RequestService service) {
        this.service = service;
    }

    @PostMapping
    ResponseEntity<RequestWithLink> create(@AuthenticationPrincipal AuthenticatedUser user,
                                           @Valid @RequestBody CreateRequestInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(user, body));
    }

    @GetMapping
    RequestPage list(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam(required = false) String status,
                     @RequestParam(required = false) UUID clienteId, @RequestParam(defaultValue = "0") int pagina,
                     @RequestParam(defaultValue = "25") int tamanho) {
        return service.list(user, status, clienteId, pagina, tamanho);
    }

    @GetMapping("/{id}")
    RequestView get(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return service.get(user, id);
    }

    @PostMapping("/{id}/link/renovar")
    RequestWithLink renewLink(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return service.renewLink(user, id);
    }

    @PostMapping("/{id}/link/revogar")
    RequestView revokeLink(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return service.revokeLink(user, id);
    }
}
