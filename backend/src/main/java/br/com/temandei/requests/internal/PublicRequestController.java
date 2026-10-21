package br.com.temandei.requests.internal;

import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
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
import org.springframework.web.bind.annotation.RestController;

/**
 * Pagina do cliente final (sem login): o token do link e a unica credencial. Estas rotas nao usam sessao nem cookie e
 * ficam fora do CSRF (ver SecurityConfig); o abuso e contido por link e por IP (RateLimitFilter).
 */
@RestController
@RequestMapping("/api/public/r/{token}")
class PublicRequestController {

    private final PublicRequestService service;

    PublicRequestController(PublicRequestService service) {
        this.service = service;
    }

    @GetMapping
    PublicRequestView view(@PathVariable String token) {
        return service.view(token);
    }

    /** O logo do escritorio, carregado so depois da pagina (nao pesa na primeira tela). Imagem ja recodificada pelo servidor. */
    @GetMapping("/logo")
    ResponseEntity<byte[]> logo(@PathVariable String token) {
        PublicRequestService.Logo logo = service.logo(token);
        return ResponseEntity.ok().contentType(org.springframework.http.MediaType.parseMediaType(logo.contentType()))
                .header("X-Content-Type-Options", "nosniff")
                .header("Cache-Control", "private, max-age=300")
                .body(logo.bytes());
    }

    @PostMapping("/itens/{itemId}/envios")
    ResponseEntity<UploadStarted> startUpload(@PathVariable String token, @PathVariable UUID itemId,
                                              @Valid @RequestBody StartUploadInput body, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(service.startUpload(token, itemId, body, request.getRemoteAddr()));
    }

    @PostMapping("/itens/{itemId}/envios/{fileId}/concluir")
    PublicRequestView completeUpload(@PathVariable String token, @PathVariable UUID itemId, @PathVariable UUID fileId,
                                     HttpServletRequest request) {
        return service.completeUpload(token, itemId, fileId, request.getRemoteAddr());
    }

    @DeleteMapping("/itens/{itemId}/envios/{fileId}")
    PublicRequestView deleteUpload(@PathVariable String token, @PathVariable UUID itemId, @PathVariable UUID fileId,
                                   HttpServletRequest request) {
        return service.deleteUpload(token, itemId, fileId, request.getRemoteAddr());
    }

    @PutMapping("/itens/{itemId}/resposta")
    PublicRequestView answer(@PathVariable String token, @PathVariable UUID itemId, @Valid @RequestBody AnswerInput body,
                             HttpServletRequest request) {
        return service.answer(token, itemId, body, request.getRemoteAddr());
    }

    @PostMapping("/itens/{itemId}/nao-se-aplica")
    PublicRequestView notApplicable(@PathVariable String token, @PathVariable UUID itemId,
                                    @Valid @RequestBody NotApplicableInput body, HttpServletRequest request) {
        return service.notApplicable(token, itemId, body, request.getRemoteAddr());
    }
}
