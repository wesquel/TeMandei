package br.com.temandei.shared.tenant;

import javax.sql.DataSource;

import jakarta.persistence.EntityManagerFactory;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.PlatformTransactionManager;

/** Substitui o gerenciador de transacoes padrao do Boot por um que aplica o contexto do tenant (RLS). */
@Configuration
class TenantTransactionConfig {

    @Bean
    PlatformTransactionManager transactionManager(EntityManagerFactory entityManagerFactory, DataSource dataSource) {
        return new TenantAwareTransactionManager(entityManagerFactory, dataSource);
    }
}
