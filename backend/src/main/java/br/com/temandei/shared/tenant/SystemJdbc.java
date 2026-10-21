package br.com.temandei.shared.tenant;

import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * Acesso ao banco com o papel {@code temandei_system} (ignora o RLS), reservado aos jobs que precisam ENXERGAR todos os
 * escritorios, como "quais escritorios tem lembrete vencido". Quem usa deve marcar o metodo com {@link SystemScope} e devolver
 * so identificadores: o trabalho de verdade roda depois, escritorio por escritorio, com o papel sem privilegio e o RLS ligado.
 * <p>
 * Fica de fora do {@code DataSource} principal de proposito: nenhuma requisicao de usuario chega a ele.
 */
public final class SystemJdbc {

    private final JdbcClient client;
    private final org.springframework.transaction.support.TransactionTemplate transaction;

    SystemJdbc(DataSource dataSource) {
        this.client = JdbcClient.create(dataSource);
        this.transaction = new org.springframework.transaction.support.TransactionTemplate(
                new org.springframework.jdbc.datasource.DataSourceTransactionManager(dataSource));
    }

    public JdbcClient client() {
        return client;
    }

    /** Transacao do papel de sistema (independente das transacoes por escritorio da aplicacao). */
    public <T> T inTransaction(java.util.function.Supplier<T> action) {
        return transaction.execute(status -> action.get());
    }
}
