package br.com.temandei.clients.internal;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

import br.com.temandei.identity.CurrentUser;
import br.com.temandei.shared.web.ApiException;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Importacao em duas etapas: {@code previa} (cabecalhos e mapeamento sugerido) e a importacao em si. */
@RestController
@RequestMapping("/api/clientes/importacao")
class ClientImportController {

    private final ClientImportService service;
    private final JsonMapper json;

    ClientImportController(ClientImportService service, JsonMapper json) {
        this.service = service;
        this.json = json;
    }

    @PostMapping(path = "/previa", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ClientImportService.Preview preview(@RequestParam("arquivo") MultipartFile file) {
        return service.preview(bytes(file));
    }

    /**
     * @param mapeamento   JSON {@code {"nome":0,"etiquetas":3,"email":2,...}} com o indice da coluna de cada campo
     * @param validarApenas se verdadeiro, simula e nao grava nada
     */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ClientImportService.Report run(@RequestParam("arquivo") MultipartFile file,
                                   @RequestParam("mapeamento") String mapeamento,
                                   @RequestParam(defaultValue = "false") boolean validarApenas) {
        Map<String, Integer> mapping;
        try {
            mapping = new LinkedHashMap<>(json.readValue(mapeamento, new TypeReference<Map<String, Integer>>() { }));
        } catch (RuntimeException e) {
            throw ApiException.badRequest("MAPEAMENTO_INVALIDO", "O mapeamento das colunas está inválido.");
        }
        return service.run(CurrentUser.require().escritorioId(), bytes(file), mapping, validarApenas);
    }

    private static byte[] bytes(MultipartFile file) {
        try {
            return file.getBytes();
        } catch (IOException e) {
            throw ApiException.badRequest("PLANILHA_INVALIDA", "Não foi possível ler o arquivo enviado.");
        }
    }
}
