package br.com.temandei.templates.internal;

import java.util.List;
import java.util.UUID;

import br.com.temandei.identity.CurrentUser;

import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/modelos")
class TemplateController {

    private final TemplateService service;

    TemplateController(TemplateService service) {
        this.service = service;
    }

    private static UUID office() {
        return CurrentUser.require().escritorioId();
    }

    @GetMapping
    List<ModelSummaryView> list(@RequestParam(defaultValue = "false") boolean arquivados) {
        return service.list(office(), arquivados);
    }

    @GetMapping("/biblioteca")
    List<ModelSummaryView> library() {
        return service.library(office());
    }

    @GetMapping("/{id}")
    ModelView get(@PathVariable UUID id) {
        return service.get(office(), id);
    }

    @PostMapping
    ResponseEntity<ModelView> create(@Valid @RequestBody ModelInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(office(), body));
    }

    @PutMapping("/{id}")
    ModelView update(@PathVariable UUID id, @Valid @RequestBody ModelInput body) {
        return service.update(office(), id, body);
    }

    @PostMapping("/{id}/duplicar")
    ResponseEntity<ModelView> duplicate(@PathVariable UUID id) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.duplicate(office(), id));
    }

    @PostMapping("/{id}/arquivar")
    ModelView archive(@PathVariable UUID id) {
        return service.archive(office(), id);
    }

    @PostMapping("/{id}/restaurar")
    ModelView restore(@PathVariable UUID id) {
        return service.restore(office(), id);
    }
}
