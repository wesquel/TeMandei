package br.com.temandei.templates.internal;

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
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Catalogo de itens prontos para montar modelos (base, guardados pelo escritorio e ja usados por ele). */
@RestController
@RequestMapping("/api/modelos/itens-base")
class ItemBaseController {

    private final ItemBaseService service;

    ItemBaseController(ItemBaseService service) {
        this.service = service;
    }

    private static UUID office() {
        return CurrentUser.require().escritorioId();
    }

    @GetMapping
    List<ItemBaseView> list(@RequestParam(required = false) String categoria, @RequestParam(required = false) String busca,
                            @RequestParam(defaultValue = "false") boolean sugeridos) {
        return service.list(office(), categoria, busca, sugeridos);
    }

    /** "Salvar este item nos meus itens". */
    @PostMapping("/proprios")
    ResponseEntity<ItemBaseView> save(@Valid @RequestBody ItemInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.saveOwn(office(), body));
    }

    @DeleteMapping("/proprios/{id}")
    ResponseEntity<Void> delete(@PathVariable UUID id) {
        service.deleteOwn(office(), id);
        return ResponseEntity.noContent().build();
    }
}
