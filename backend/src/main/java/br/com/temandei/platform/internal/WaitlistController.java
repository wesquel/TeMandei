package br.com.temandei.platform.internal;

import br.com.temandei.notifications.EmailSender;

import jakarta.validation.Valid;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;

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
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/**
 * Lista de espera da landing page (rota publica, sem login). Responde igual quer o e-mail seja novo ou repetido,
 * para nao revelar quem ja se inscreveu, e ignora em silencio o que vier com o campo escondido preenchido (robo).
 * Quando ha {@code temandei.operator.email}, cada pessoa NOVA na lista gera um aviso para o operador (fora da thread da requisicao,
 * para o tempo de resposta nao contar quem ja estava na lista; falha de envio so vai para o log, sem o endereco).
 */
@RestController
@RequestMapping("/api/public/lista-de-espera")
class WaitlistController {

    private static final Logger LOG = LoggerFactory.getLogger(WaitlistController.class);

    private final JdbcClient jdbc;
    private final Clock clock;
    private final EmailSender sender;
    private final String operatorEmail;
    private final Executor executor;

    WaitlistController(JdbcClient jdbc, Clock clock, EmailSender sender, @Value("${temandei.operator.email:}") String operatorEmail,
                       @Value("${temandei.waitlist.async-mail:true}") boolean async) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.sender = sender;
        this.operatorEmail = operatorEmail == null ? "" : operatorEmail.trim();
        this.executor = async ? Executors.newVirtualThreadPerTaskExecutor() : Runnable::run;
    }

    @PostMapping
    ResponseEntity<WaitlistResult> join(@Valid @RequestBody WaitlistInput input) {
        if (input.website() != null && !input.website().isBlank()) {
            return ResponseEntity.status(HttpStatus.CREATED).body(new WaitlistResult(true));
        }
        List<String> how = input.comoCobra() == null ? List.of() : input.comoCobra().stream().distinct().toList();
        int inserted = jdbc.sql("""
                        insert into lista_espera (id, nome, email, whatsapp, tamanho_equipe, faixa_clientes, como_cobra,
                                                  ferramenta, origem, consentimento_em)
                        values (:id, :nome, :email, :whats, :equipe, :clientes, cast(:como as text[]), :ferr, :origem, :consent)
                        on conflict do nothing""")
                .param("id", UUID.randomUUID()).param("nome", input.nome().trim())
                .param("email", input.email().trim().toLowerCase(Locale.ROOT))
                .param("whats", blankToNull(input.whatsapp()), Types.VARCHAR)
                .param("equipe", blankToNull(input.equipe()), Types.VARCHAR).param("clientes", blankToNull(input.clientes()), Types.VARCHAR)
                .param("como", "{" + String.join(",", how) + "}")
                .param("ferr", blankToNull(input.ferramenta()), Types.VARCHAR)
                .param("origem", blankToNull(input.origem()), Types.VARCHAR)
                .param("consent", OffsetDateTime.now(clock))
                .update();
        if (inserted == 1) {
            notifyOperator(input, how);
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(new WaitlistResult(true));
    }

    private void notifyOperator(WaitlistInput input, List<String> how) {
        if (operatorEmail.isEmpty()) {
            return;
        }
        String body = "Entrou alguém na lista de espera do TeMandei.\n\n"
                + "Nome: " + input.nome().trim() + "\n"
                + "E-mail: " + input.email().trim().toLowerCase(Locale.ROOT) + "\n"
                + "WhatsApp: " + (blankToNull(input.whatsapp()) == null ? "-" : input.whatsapp().trim()) + "\n"
                + "Equipe: " + (blankToNull(input.equipe()) == null ? "-" : input.equipe()) + "\n"
                + "Clientes: " + (blankToNull(input.clientes()) == null ? "-" : input.clientes()) + "\n"
                + "Como cobra hoje: " + (how.isEmpty() ? "-" : String.join(", ", how)) + "\n"
                + "Ferramenta: " + (blankToNull(input.ferramenta()) == null ? "-" : input.ferramenta().trim()) + "\n"
                + "Origem: " + (blankToNull(input.origem()) == null ? "-" : input.origem().trim()) + "\n\n"
                + "Para ver a lista inteira: make leads\n";
        executor.execute(() -> {
            try {
                sender.send(new EmailSender.EmailMessage(operatorEmail, "Nova pessoa na lista de espera do TeMandei", body, null, java.util.Map.of()));
            } catch (RuntimeException e) {
                LOG.warn("Falha ao avisar o operador da lista de espera: {}", e.getClass().getSimpleName());
            }
        });
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
