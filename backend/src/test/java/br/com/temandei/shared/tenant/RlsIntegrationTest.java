package br.com.temandei.shared.tenant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;

import br.com.temandei.support.PostgresTestBase;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Prova, contra um Postgres real, que o RLS isola os escritorios MESMO quando o codigo da aplicacao
 * "esquece" o filtro: todas as consultas abaixo sao SQL cru, sem WHERE de escritorio.
 * O pool tem uma unica conexao para provar que o contexto nao vaza entre transacoes.
 */
@SpringBootTest(properties = "spring.datasource.hikari.maximum-pool-size=1")
class RlsIntegrationTest extends PostgresTestBase {

    @Autowired
    JdbcClient jdbc;
    @Autowired
    PlatformTransactionManager transactionManager;

    private TransactionTemplate tx() {
        return new TransactionTemplate(transactionManager);
    }

    private void createOffice(UUID officeId, UUID userId, String email) {
        TenantContext.callWith(new TenantContext.Scope(officeId, email), () -> tx().execute(status -> {
            jdbc.sql("insert into escritorio (id, nome) values (:id, :nome)")
                    .param("id", officeId).param("nome", "Escritorio " + officeId).update();
            jdbc.sql("""
                            insert into usuario (id, escritorio_id, nome, email, senha_hash, papel)
                            values (:id, :e, 'Fulano', :email, 'x', 'ADMIN')""")
                    .param("id", userId).param("e", officeId).param("email", email).update();
            return null;
        }));
    }

    private long countUsers(TenantContext.Scope scope) {
        return TenantContext.callWith(scope, () -> tx().execute(status ->
                jdbc.sql("select count(*) from usuario").query(Long.class).single()));
    }

    private long countOffices(TenantContext.Scope scope) {
        return TenantContext.callWith(scope, () -> tx().execute(status ->
                jdbc.sql("select count(*) from escritorio").query(Long.class).single()));
    }

    private record Fixture(UUID officeA, String emailA, UUID officeB, String emailB) {
    }

    private Fixture twoOffices() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        String emailA = "a-" + a + "@teste.com";
        String emailB = "b-" + b + "@teste.com";
        createOffice(a, UUID.randomUUID(), emailA);
        createOffice(b, UUID.randomUUID(), emailB);
        return new Fixture(a, emailA, b, emailB);
    }

    @Test
    void eachOfficeSeesOnlyItsOwnRowsWithoutAnyWhereClause() {
        Fixture f = twoOffices();

        assertThat(countUsers(TenantContext.Scope.ofEscritorio(f.officeA()))).isEqualTo(1);
        assertThat(countUsers(TenantContext.Scope.ofEscritorio(f.officeB()))).isEqualTo(1);
        assertThat(countOffices(TenantContext.Scope.ofEscritorio(f.officeA()))).isEqualTo(1);
    }

    @Test
    void withoutContextTheDatabaseReturnsNothing() {
        twoOffices();

        long users = tx().execute(status -> jdbc.sql("select count(*) from usuario").query(Long.class).single());
        long offices = tx().execute(status -> jdbc.sql("select count(*) from escritorio").query(Long.class).single());

        assertThat(users).isZero();
        assertThat(offices).isZero();
    }

    @Test
    void anotherOfficesRowIsInvisibleEvenWhenAskedByEmail() {
        Fixture f = twoOffices();

        long seen = TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () -> tx().execute(status ->
                jdbc.sql("select count(*) from usuario where lower(email) = :e")
                        .param("e", f.emailB()).query(Long.class).single()));

        assertThat(seen).isZero();
    }

    @Test
    void loginScopeRevealsOnlyTheRowWithThatEmail() {
        Fixture f = twoOffices();

        assertThat(countUsers(TenantContext.Scope.ofLogin(f.emailB()))).isEqualTo(1);
        assertThat(countUsers(TenantContext.Scope.ofLogin("naoexiste-" + UUID.randomUUID() + "@teste.com"))).isZero();
        // O e-mail de login nao abre as outras tabelas.
        assertThat(countOffices(TenantContext.Scope.ofLogin(f.emailB()))).isZero();
    }

    @Test
    void cannotWriteIntoAnotherOffice() {
        Fixture f = twoOffices();

        assertThatThrownBy(() -> TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () ->
                tx().execute(status -> jdbc.sql("""
                                insert into usuario (id, escritorio_id, nome, email, senha_hash, papel)
                                values (:id, :e, 'Intruso', :email, 'x', 'COLAB')""")
                        .param("id", UUID.randomUUID()).param("e", f.officeB())
                        .param("email", "intruso-" + UUID.randomUUID() + "@teste.com").update())))
                .isInstanceOf(DataAccessException.class)
                // O Spring traduz o SQLState 42501; o texto do Postgres fica na causa raiz.
                .rootCause().hasMessageContaining("row-level security");
    }

    @Test
    void cannotUpdateOrDeleteAnotherOfficesRows() {
        Fixture f = twoOffices();

        int updated = TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () -> tx().execute(status ->
                jdbc.sql("update usuario set nome = 'hackeado'").update()));
        int deleted = TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () -> tx().execute(status ->
                jdbc.sql("delete from usuario").update()));

        assertThat(updated).isEqualTo(1);   // so o usuario do proprio escritorio
        assertThat(deleted).isEqualTo(1);
        assertThat(countUsers(TenantContext.Scope.ofEscritorio(f.officeB()))).isEqualTo(1); // B intacto
    }

    @Test
    void contextDoesNotLeakBetweenTransactionsOnTheSameConnection() {
        Fixture f = twoOffices();

        Integer firstPid = TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () -> tx().execute(status -> {
            assertThat(jdbc.sql("select count(*) from usuario").query(Long.class).single()).isEqualTo(1);
            return jdbc.sql("select pg_backend_pid()").query(Integer.class).single();
        }));
        // Sem contexto, na mesma conexao (pool de 1): nada do escritorio anterior pode restar.
        record After(Integer pid, Long users, String setting) {
        }
        After after = tx().execute(status -> new After(
                jdbc.sql("select pg_backend_pid()").query(Integer.class).single(),
                jdbc.sql("select count(*) from usuario").query(Long.class).single(),
                jdbc.sql("select coalesce(current_setting('app.escritorio_id', true), 'NULO')").query(String.class).single()));

        assertThat(after.pid()).isEqualTo(firstPid);
        assertThat(after.users()).isZero();
        assertThat(after.setting()).isIn("", "NULO");
    }

    @Test
    void officeCannotChangeInsideATransaction() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        assertThatThrownBy(() -> TenantContext.callWith(TenantContext.Scope.ofEscritorio(a), () ->
                tx().execute(status -> TenantContext.callWith(TenantContext.Scope.ofEscritorio(b), () -> 1))))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("dentro de uma transacao");
    }

    @Test
    void theSharedLibraryIsReadableByEveryoneButNeverWritable() {
        Fixture f = twoOffices();

        long visible = TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () -> tx().execute(status ->
                jdbc.sql("select count(*) from modelo where escritorio_id is null").query(Long.class).single()));
        int updated = TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () -> tx().execute(status ->
                jdbc.sql("update modelo set nome = 'hackeado' where escritorio_id is null").update()));
        int deleted = TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () -> tx().execute(status ->
                jdbc.sql("delete from modelo_item where escritorio_id is null").update()));

        assertThat(visible).isGreaterThanOrEqualTo(4);
        assertThat(updated).isZero();
        assertThat(deleted).isZero();
        assertThatThrownBy(() -> TenantContext.callWith(TenantContext.Scope.ofEscritorio(f.officeA()), () ->
                tx().execute(status -> jdbc.sql("""
                                insert into modelo (id, escritorio_id, nome) values (:id, null, 'Pirata')""")
                        .param("id", UUID.randomUUID()).update())))
                .isInstanceOf(DataAccessException.class);
    }

    // ---------------------------------------------------- papeis do banco

    @Test
    void appRoleWithoutContextSeesNothingAndIsNotAnOwner() throws SQLException {
        twoOffices();
        try (Connection c = connectAs("temandei_app", APP_PASSWORD); Statement s = c.createStatement()) {
            assertThat(single(s, "select count(*) from usuario")).isZero();
            assertThatThrownBy(() -> s.execute("create table invasor (id int)"))
                    .isInstanceOf(SQLException.class).hasMessageContaining("permission denied");
            assertThatThrownBy(() -> s.execute("alter table usuario disable row level security"))
                    .isInstanceOf(SQLException.class);
        }
    }

    @Test
    void forceRlsAppliesEvenToTheTableOwner() throws SQLException {
        twoOffices();
        try (Connection c = connectAs("temandei_owner", OWNER_PASSWORD); Statement s = c.createStatement()) {
            assertThat(single(s, "select count(*) from usuario")).isZero();
        }
    }

    @Test
    void systemRoleBypassesRlsForJobs() throws SQLException {
        twoOffices();
        try (Connection c = connectAs("temandei_system", SYSTEM_PASSWORD); Statement s = c.createStatement()) {
            assertThat(single(s, "select count(*) from escritorio")).isGreaterThanOrEqualTo(2);
        }
    }

    private static long single(Statement statement, String sql) throws SQLException {
        try (ResultSet rs = statement.executeQuery(sql)) {
            rs.next();
            return rs.getLong(1);
        }
    }
}
