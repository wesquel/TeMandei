package br.com.temandei.shared.tenant;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.Objects;
import javax.sql.DataSource;

import jakarta.persistence.EntityManagerFactory;

import org.springframework.jdbc.datasource.DataSourceUtils;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.TransactionDefinition;

/**
 * Executa {@code set_config(..., true)} logo depois de abrir cada transacao, o equivalente a
 * {@code SET LOCAL}. O valor vale so ate o commit/rollback, entao nao vaza entre requisicoes que
 * reaproveitam a mesma conexao do pool. Sempre grava, mesmo sem contexto (valor vazio), para que
 * o estado da transacao nunca dependa do que a conexao fazia antes.
 */
public class TenantAwareTransactionManager extends JpaTransactionManager {

    private static final String SQL = "select set_config('app.escritorio_id', ?, true), "
            + "set_config('app.login_email', ?, true), set_config('app.lookup_hash', ?, true)";

    public TenantAwareTransactionManager(EntityManagerFactory entityManagerFactory, DataSource dataSource) {
        super(entityManagerFactory);
        setDataSource(dataSource);
    }

    @Override
    protected void doBegin(Object transaction, TransactionDefinition definition) {
        super.doBegin(transaction, definition);
        DataSource dataSource = Objects.requireNonNull(getDataSource(), "dataSource");
        TenantContext.Scope scope = TenantContext.current().orElse(null);
        String escritorio = scope == null || scope.escritorioId() == null ? "" : scope.escritorioId().toString();
        String email = scope == null || scope.loginEmail() == null ? "" : scope.loginEmail();
        String lookup = scope == null || scope.lookupHash() == null ? "" : scope.lookupHash();

        Connection connection = DataSourceUtils.getConnection(dataSource);
        try (PreparedStatement statement = connection.prepareStatement(SQL)) {
            statement.setString(1, escritorio);
            statement.setString(2, email);
            statement.setString(3, lookup);
            statement.execute();
        } catch (SQLException e) {
            throw new CannotCreateTransactionException("Nao foi possivel definir o contexto do escritorio", e);
        } finally {
            DataSourceUtils.releaseConnection(connection, dataSource);
        }
    }
}
