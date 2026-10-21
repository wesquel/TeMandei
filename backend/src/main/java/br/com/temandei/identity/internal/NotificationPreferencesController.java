package br.com.temandei.identity.internal;

import br.com.temandei.identity.AuthenticatedUser;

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

import br.com.temandei.shared.tenant.TenantContext;

/** O que o usuario quer receber por e-mail: aviso na hora quando um cliente termina e o resumo das 8h. */
@RestController
@RequestMapping("/api/conta/notificacoes")
class NotificationPreferencesController {

    /**
     * {@code dicasInicio} e {@code checklistDispensado}: omitidos = nao mudam (clientes antigos nao conhecem os campos).
     * {@code checklistDispensado} so esconde o checklist da tela inicial; {@code dicasInicio} e o que liga os e-mails de onboarding.
     */
    record Preferences(@NotNull Boolean avisarConclusao, @NotNull Boolean resumoDiario, Boolean dicasInicio, Boolean checklistDispensado) {
    }

    private static final String SELECT = "select avisar_conclusao, resumo_diario, dicas_inicio, checklist_dispensado from usuario "
            + "where id = :id and escritorio_id = :e";

    private final JdbcClient jdbc;
    private final TransactionTemplate tx;

    NotificationPreferencesController(JdbcClient jdbc, PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
    }

    @GetMapping
    Preferences get(@AuthenticationPrincipal AuthenticatedUser user) {
        return inOffice(user, () -> tx.execute(status -> jdbc
                .sql(SELECT)
                .param("id", user.userId()).param("e", user.escritorioId())
                .query(NotificationPreferencesController::row)
                .single()));
    }

    @PutMapping
    Preferences update(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody Preferences input) {
        return inOffice(user, () -> tx.execute(status -> {
            jdbc.sql("""
                            update usuario set avisar_conclusao = :a, resumo_diario = :r, dicas_inicio = coalesce(:d, dicas_inicio),
                                               checklist_dispensado = coalesce(:c, checklist_dispensado)
                            where id = :id and escritorio_id = :e""")
                    .param("a", input.avisarConclusao()).param("r", input.resumoDiario())
                    .param("d", input.dicasInicio(), java.sql.Types.BOOLEAN)
                    .param("c", input.checklistDispensado(), java.sql.Types.BOOLEAN)
                    .param("id", user.userId()).param("e", user.escritorioId()).update();
            return jdbc.sql(SELECT)
                    .param("id", user.userId()).param("e", user.escritorioId())
                    .query(NotificationPreferencesController::row)
                    .single();
        }));
    }

    private static Preferences row(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        return new Preferences(rs.getBoolean("avisar_conclusao"), rs.getBoolean("resumo_diario"), rs.getBoolean("dicas_inicio"),
                rs.getBoolean("checklist_dispensado"));
    }

    private static <T> T inOffice(AuthenticatedUser user, java.util.function.Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(user.escritorioId()), action);
    }
}
