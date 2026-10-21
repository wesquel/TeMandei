package br.com.temandei.clients.internal;

import java.util.List;
import java.util.UUID;

import br.com.temandei.identity.CurrentUser;

import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/clientes")
class ClientController {

    private final ClientService service;

    ClientController(ClientService service) {
        this.service = service;
    }

    private static UUID office() {
        return CurrentUser.require().escritorioId();
    }

    @GetMapping
    ClientPage list(@RequestParam(required = false) String busca, @RequestParam(required = false) String etiqueta,
                    @RequestParam(defaultValue = "ATIVOS") String situacao, @RequestParam(defaultValue = "0") int pagina,
                    @RequestParam(defaultValue = "50") int tamanho) {
        return service.search(office(), busca, etiqueta, situacao, pagina, tamanho);
    }

    @GetMapping("/etiquetas")
    List<String> tags() {
        return service.tags(office());
    }

    @PostMapping
    ResponseEntity<ClientView> create(@Valid @RequestBody ClientInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(office(), body));
    }

    @GetMapping("/{id}")
    ClientView get(@PathVariable UUID id) {
        return service.get(office(), id);
    }

    @PutMapping("/{id}")
    ClientView update(@PathVariable UUID id, @Valid @RequestBody ClientUpdate body) {
        return service.update(office(), id, body);
    }

    @PostMapping("/{id}/arquivar")
    ClientView archive(@PathVariable UUID id) {
        return service.archive(office(), id);
    }

    @PostMapping("/{id}/restaurar")
    ClientView restore(@PathVariable UUID id) {
        return service.restore(office(), id);
    }

    @PostMapping("/{id}/contatos")
    ResponseEntity<ClientView> addContact(@PathVariable UUID id, @Valid @RequestBody ContactInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.addContact(office(), id, body));
    }

    @PutMapping("/{id}/contatos/{contactId}")
    ClientView updateContact(@PathVariable UUID id, @PathVariable UUID contactId, @Valid @RequestBody ContactInput body) {
        return service.updateContact(office(), id, contactId, body);
    }

    @DeleteMapping("/{id}/contatos/{contactId}")
    ClientView deleteContact(@PathVariable UUID id, @PathVariable UUID contactId) {
        return service.deleteContact(office(), id, contactId);
    }
}
