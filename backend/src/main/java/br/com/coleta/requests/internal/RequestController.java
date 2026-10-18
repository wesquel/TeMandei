package br.com.coleta.requests.internal;

import java.util.UUID;

import br.com.coleta.identity.AuthenticatedUser;

import jakarta.servlet.http.HttpServletRequest;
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
@RequestMapping("/api")
class RequestController {

    private final RequestService service;

    RequestController(RequestService service) {
        this.service = service;
    }

    @PostMapping("/solicitacoes")
    ResponseEntity<RequestWithLink> create(@AuthenticationPrincipal AuthenticatedUser user,
                                           @Valid @RequestBody CreateRequestInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(user, body));
    }

    /**
     * @param situacao ATRASADAS, VENCEM_HOJE, PARA_REVISAR ou EM_ANDAMENTO; @param busca procura no titulo e no cliente
     */
    @GetMapping("/solicitacoes")
    RequestPage list(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam(required = false) String status,
                     @RequestParam(required = false) String situacao, @RequestParam(required = false) String busca,
                     @RequestParam(required = false) UUID clienteId, @RequestParam(defaultValue = "0") int pagina,
                     @RequestParam(defaultValue = "25") int tamanho) {
        return service.list(user, status, situacao, busca, clienteId, pagina, tamanho);
    }

    @GetMapping("/solicitacoes/{id}")
    RequestView get(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return service.get(user, id);
    }

    /** O link atual do cliente, refeito pelo servidor (nao invalida nada). 409 se for de uma versao antiga. */
    @GetMapping("/solicitacoes/{id}/link")
    RequestWithLink currentLink(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return service.currentLink(user, id);
    }

    @PostMapping("/solicitacoes/{id}/link/renovar")
    RequestWithLink renewLink(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return service.renewLink(user, id);
    }

    @PostMapping("/solicitacoes/{id}/link/revogar")
    RequestView revokeLink(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return service.revokeLink(user, id);
    }

    // ------------------------------------------------------------------ revisao dos itens

    @PostMapping("/solicitacoes/{id}/itens/{itemId}/aceitar")
    RequestView accept(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID itemId,
                       HttpServletRequest request) {
        return service.acceptItem(user, id, itemId, request.getRemoteAddr());
    }

    @PostMapping("/solicitacoes/{id}/itens/{itemId}/corrigir")
    RequestView requestCorrection(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                  @PathVariable UUID itemId, @Valid @RequestBody CorrectionInput body,
                                  HttpServletRequest request) {
        return service.requestCorrection(user, id, itemId, body.motivo(), request.getRemoteAddr());
    }

    @PostMapping("/solicitacoes/{id}/itens/{itemId}/reabrir")
    RequestView reopen(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID itemId,
                       HttpServletRequest request) {
        return service.reopenItem(user, id, itemId, request.getRemoteAddr());
    }

    // ------------------------------------------------------------------ opcionais e avisos

    @PostMapping("/solicitacoes/{id}/itens/{itemId}/solicitar")
    RequestView requestOptional(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                @PathVariable UUID itemId, HttpServletRequest request) {
        return service.requestOptional(user, id, itemId, request.getRemoteAddr());
    }

    @PostMapping("/solicitacoes/{id}/itens/{itemId}/obrigatorio")
    RequestView makeRequired(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                             @PathVariable UUID itemId, HttpServletRequest request) {
        return service.makeRequired(user, id, itemId, request.getRemoteAddr());
    }

    @PostMapping("/solicitacoes/{id}/avisos")
    RequestWithLink notifyClient(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                 @Valid @RequestBody NoticeInput body, HttpServletRequest request) {
        return service.notifyClient(user, id, body, request.getRemoteAddr());
    }

    // ------------------------------------------------------------------ lembretes e WhatsApp

    /** Pausa ou retoma os lembretes automaticos desta solicitacao (os passos que vencerem pausados sao pulados). */
    @PostMapping("/solicitacoes/{id}/lembretes/pausa")
    RequestView pauseReminders(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                               @Valid @RequestBody PauseInput body, HttpServletRequest request) {
        return service.pauseReminders(user, id, body.pausados(), request.getRemoteAddr());
    }

    /** WhatsApp "um clique": o texto e o link wa.me ficam prontos, quem aperta o botao e o contador. */
    @GetMapping("/solicitacoes/{id}/wa-link")
    WhatsAppLinkView whatsAppLink(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                  @RequestParam(required = false) UUID itemId,
                                  @RequestParam(required = false) String link) {
        return service.whatsAppLink(user, id, itemId, link);
    }

    @PostMapping("/solicitacoes/{id}/aceitar-todos")
    RequestView acceptAll(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                          HttpServletRequest request) {
        return service.acceptAll(user, id, request.getRemoteAddr());
    }

    @PostMapping("/solicitacoes/{id}/concluir")
    RequestView conclude(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                         HttpServletRequest request) {
        return service.conclude(user, id, request.getRemoteAddr());
    }

    // ------------------------------------------------------------------ arquivos e auditoria

    /** POST porque cada download deixa um registro na trilha. */
    @PostMapping("/solicitacoes/{id}/arquivos/{fileId}/baixar")
    DownloadView download(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                          @PathVariable UUID fileId, HttpServletRequest request) {
        return service.download(user, id, fileId, request.getRemoteAddr());
    }

    /** POST porque cada visualizacao tambem deixa um registro na trilha. */
    @PostMapping("/solicitacoes/{id}/arquivos/{fileId}/visualizar")
    DownloadView view(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                      @PathVariable UUID fileId, HttpServletRequest request) {
        return service.view(user, id, fileId, request.getRemoteAddr());
    }

    @PostMapping("/solicitacoes/{id}/visualizada")
    ResponseEntity<Void> markViewed(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                    HttpServletRequest request) {
        service.markViewed(user, id, request.getRemoteAddr());
        return ResponseEntity.noContent().build();
    }

    // ----------------------------------------------------------------------- painel "Hoje"

    @GetMapping("/painel/hoje")
    TodayView today(@AuthenticationPrincipal AuthenticatedUser user) {
        return service.today(user);
    }
}
