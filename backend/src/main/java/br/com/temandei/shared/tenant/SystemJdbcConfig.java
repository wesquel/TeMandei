package br.com.temandei.shared.tenant;

import com.zaxxer.hikari.HikariDataSource;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Cria o acesso do sistema so quando {@code temandei.system-db.url} existe. A conexao e pequena (dois no maximo) porque so
 * os jobs usam. O pool nao e exposto como {@code DataSource}: isso desligaria o do Spring Boot.
 */
@Configuration
@ConditionalOnProperty("temandei.system-db.url")
class SystemJdbcConfig {

    @Bean(destroyMethod = "close")
    SystemPool systemPool(@org.springframework.beans.factory.annotation.Value("${temandei.system-db.url}") String url,
                          @org.springframework.beans.factory.annotation.Value("${temandei.system-db.username}") String username,
                          @org.springframework.beans.factory.annotation.Value("${temandei.system-db.password}") String password) {
        HikariDataSource pool = new HikariDataSource();
        pool.setJdbcUrl(url);
        pool.setUsername(username);
        pool.setPassword(password);
        pool.setMaximumPoolSize(2);
        pool.setPoolName("temandei-system");
        return new SystemPool(pool);
    }

    @Bean
    SystemJdbc systemJdbc(SystemPool pool) {
        return new SystemJdbc(pool.dataSource());
    }

    /** Guarda o pool fora do tipo DataSource e o fecha junto com a aplicacao. */
    static final class SystemPool implements AutoCloseable {

        private final HikariDataSource dataSource;

        SystemPool(HikariDataSource dataSource) {
            this.dataSource = dataSource;
        }

        HikariDataSource dataSource() {
            return dataSource;
        }

        @Override
        public void close() {
            dataSource.close();
        }
    }
}
