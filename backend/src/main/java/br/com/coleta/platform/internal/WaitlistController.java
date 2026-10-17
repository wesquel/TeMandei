package br.com.coleta.platform.internal;

import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.sql.Types;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Lista de espera da landing page (rota publica, sem login). Responde igual quer o e-mail seja novo ou repetido,
 * para nao revelar quem ja se inscreveu, e ignora em silencio o que vier com o campo escondido preenchido (robo).
 */
@RestController
@RequestMapping("/api/public/lista-de-espera")
class WaitlistController {

    private final JdbcClient jdbc;
    private final Clock clock;

    WaitlistController(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @PostMapping
    ResponseEntity<WaitlistResult> join(@Valid @RequestBody WaitlistInput input) {
        if (input.website() != null && !input.website().isBlank()) {
            return ResponseEntity.status(HttpStatus.CREATED).body(new WaitlistResult(true));
        }
        List<String> how = input.comoCobra() == null ? List.of() : input.comoCobra().stream().distinct().toList();
        jdbc.sql("""
                        insert into lista_espera (id, nome, email, whatsapp, tamanho_equipe, faixa_clientes, como_cobra,
                                                  ferramenta, origem, consentimento_em)
                        values (:id, :nome, :email, :whats, :equipe, :clientes, cast(:como as text[]), :ferr, :origem, :consent)
                        on conflict do nothing""")
                .param("id", UUID.randomUUID()).param("nome", input.nome().trim())
                .param("email", input.email().trim().toLowerCase(Locale.ROOT))
                .param("whats", blankToNull(input.whatsapp()), Types.VARCHAR)
                .param("equipe", input.equipe()).param("clientes", input.clientes())
                .param("como", "{" + String.join(",", how) + "}")
                .param("ferr", blankToNull(input.ferramenta()), Types.VARCHAR)
                .param("origem", blankToNull(input.origem()), Types.VARCHAR)
                .param("consent", OffsetDateTime.now(clock))
                .update();
        return ResponseEntity.status(HttpStatus.CREATED).body(new WaitlistResult(true));
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
