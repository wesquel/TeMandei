package br.com.temandei.requests.internal;

import java.util.List;
import java.util.UUID;

import br.com.temandei.identity.AuthenticatedUser;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Recorrencias mensais: "todo dia 5, peça o fechamento a todos os clientes da etiqueta X". */
@RestController
@RequestMapping("/api/recorrencias")
class RecurrenceController {

    private final RecurrenceService service;

    RecurrenceController(RecurrenceService service) {
        this.service = service;
    }

    @GetMapping
    List<RecurrenceView> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return service.list(user);
    }

    @PostMapping
    ResponseEntity<RecurrenceView> create(@AuthenticationPrincipal AuthenticatedUser user,
                                          @Valid @RequestBody RecurrenceInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(user, body));
    }

    @PutMapping("/{id}")
    RecurrenceView update(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                          @Valid @RequestBody RecurrenceInput body) {
        return service.update(user, id, body);
    }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        service.delete(user, id);
        return ResponseEntity.noContent().build();
    }
}

record RecurrenceInput(
        @Size(max = 120, message = "O nome é longo demais.") String nome,
        @NotNull(message = "Escolha o modelo.") UUID modeloId,
        @Size(max = 40, message = "A etiqueta pode ter até 40 caracteres.") String etiqueta,
        @NotNull(message = "Informe o dia do mês.") @Min(value = 1, message = "Use um dia entre 1 e 28.")
        @Max(value = 28, message = "Use um dia entre 1 e 28.") Integer diaDoMes,
        @NotNull(message = "Informe o prazo.") @Min(value = 1, message = "O prazo deve ser de 1 a 90 dias.")
        @Max(value = 90, message = "O prazo deve ser de 1 a 90 dias.") Integer prazoDias,
        Boolean ativa) {
}

record RecurrenceView(UUID id, String nome, UUID modeloId, String modeloNome, String etiqueta, int diaDoMes, int prazoDias,
                      boolean ativa, String ultimaCompetencia) {
}
