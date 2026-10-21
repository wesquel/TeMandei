package br.com.temandei.identity.internal;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.identity.OfficeUsers;
import br.com.temandei.shared.tenant.EscritorioId;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class OfficeUsersImpl implements OfficeUsers {

    private final JdbcClient jdbc;
    private final TransactionTemplate tx;

    OfficeUsersImpl(JdbcClient jdbc, PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
    }

    @Override
    public List<UserContact> forCompletionNotice(EscritorioId escritorioId) {
        return list(escritorioId, "avisar_conclusao and email_verificado_em is not null");
    }

    @Override
    public List<UserContact> forDailySummary(EscritorioId escritorioId) {
        return list(escritorioId, "resumo_diario and email_verificado_em is not null");
    }

    @Override
    public List<UserContact> admins(EscritorioId escritorioId) {
        return list(escritorioId, "papel = 'ADMIN'");
    }

    @Override
    public List<UserContact> forOnboarding(EscritorioId escritorioId) {
        return list(escritorioId, "papel = 'ADMIN' and dicas_inicio and email_verificado_em is not null");
    }

    @Override
    public Optional<UserContact> find(EscritorioId escritorioId, UUID userId) {
        return tx.execute(status -> jdbc.sql("select id, nome, email from usuario where id = :id and escritorio_id = :e and desativado_em is null")
                .param("id", userId).param("e", escritorioId.value())
                .query((rs, n) -> new UserContact(rs.getObject("id", UUID.class), rs.getString("nome"), rs.getString("email")))
                .optional());
    }

    /** O nome da coluna vem do codigo (nunca de entrada de usuario). */
    private List<UserContact> list(EscritorioId escritorioId, String preferenceColumn) {
        return tx.execute(status -> jdbc.sql("select id, nome, email from usuario where escritorio_id = :e and desativado_em is null and "
                        + preferenceColumn + " order by lower(nome)")
                .param("e", escritorioId.value())
                .query((rs, n) -> new UserContact(rs.getObject("id", UUID.class), rs.getString("nome"), rs.getString("email")))
                .list());
    }
}
