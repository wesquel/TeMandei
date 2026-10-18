package br.com.coleta.identity.internal;

import br.com.coleta.identity.AuthenticatedUser;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import br.com.coleta.shared.tenant.TenantContext;

/** O que o usuario quer receber por e-mail: aviso na hora quando um cliente termina e o resumo das 8h. */
@RestController
@RequestMapping("/api/conta/notificacoes")
class NotificationPreferencesController {

    record Preferences(@NotNull Boolean avisarConclusao, @NotNull Boolean resumoDiario) {
    }

    private final JdbcClient jdbc;
    private final TransactionTemplate tx;

    NotificationPreferencesController(JdbcClient jdbc, PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
    }

    @GetMapping
    Preferences get(@AuthenticationPrincipal AuthenticatedUser user) {
        return inOffice(user, () -> tx.execute(status -> jdbc
                .sql("select avisar_conclusao, resumo_diario from usuario where id = :id and escritorio_id = :e")
                .param("id", user.userId()).param("e", user.escritorioId())
                .query((rs, n) -> new Preferences(rs.getBoolean("avisar_conclusao"), rs.getBoolean("resumo_diario")))
                .single()));
    }

    @PutMapping
    Preferences update(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody Preferences input) {
        return inOffice(user, () -> tx.execute(status -> {
            jdbc.sql("update usuario set avisar_conclusao = :a, resumo_diario = :r where id = :id and escritorio_id = :e")
                    .param("a", input.avisarConclusao()).param("r", input.resumoDiario())
                    .param("id", user.userId()).param("e", user.escritorioId()).update();
            return input;
        }));
    }

    private static <T> T inOffice(AuthenticatedUser user, java.util.function.Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(user.escritorioId()), action);
    }
}
