package br.com.temandei.files.internal;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import br.com.temandei.shared.web.ApiException;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Pontos de envio e download das URLs assinadas do armazenamento local. Nao exigem login: a assinatura e a
 * credencial (ver SecurityConfig). Na Fase B os mesmos papeis sao do S3 e este controlador deixa de existir.
 */
@RestController
@RequestMapping("/api/storage")
@ConditionalOnProperty(name = "temandei.storage.type", havingValue = "local", matchIfMissing = true)
class LocalStorageController {

    private final LocalFileStorage storage;

    LocalStorageController(LocalFileStorage storage) {
        this.storage = storage;
    }

    @PutMapping("/object")
    ResponseEntity<Void> upload(@RequestParam String op, @RequestParam String key, @RequestParam long size,
                                @RequestParam("ct") String contentType, @RequestParam long exp, @RequestParam String sig,
                                HttpServletRequest request) throws IOException {
        if (!"PUT".equals(op)) {
            throw ApiException.forbidden("URL_INVALIDA", "Este endereço é inválido ou expirou.");
        }
        storage.acceptUpload(key, size, contentType, exp, sig, request.getContentLengthLong(), request.getContentType(),
                request.getInputStream());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/object")
    ResponseEntity<Resource> download(@RequestParam String op, @RequestParam String key, @RequestParam String name,
                                      @RequestParam(required = false) String ct, @RequestParam long exp,
                                      @RequestParam String sig) {
        if ("VIEW".equals(op)) {
            // Visualizacao inline: o tipo vem da assinatura (PDF e imagens ja inspecionados), nunca sniffado, e a pagina so
            // pode ser embutida por este mesmo site (o visualizador do painel usa um iframe).
            LocalFileStorage.Download view = storage.prepareView(key, name, ct, exp, sig);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType(ct))
                    .header(HttpHeaders.CONTENT_DISPOSITION,
                            ContentDisposition.inline().filename(view.name(), StandardCharsets.UTF_8).build().toString())
                    .header("X-Content-Type-Options", "nosniff")
                    .header("Content-Security-Policy", "frame-ancestors 'self'")
                    .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                    .body(new FileSystemResource(view.path()));
        }
        if (!"GET".equals(op)) {
            throw ApiException.forbidden("URL_INVALIDA", "Este endereço é inválido ou expirou.");
        }
        LocalFileStorage.Download download = storage.prepareDownload(key, name, exp, sig);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(download.name(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(new FileSystemResource(download.path()));
    }
}
