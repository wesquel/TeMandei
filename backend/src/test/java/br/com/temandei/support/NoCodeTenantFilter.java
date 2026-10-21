package br.com.temandei.support;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.sql.DataSource;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.datasource.DelegatingDataSource;

/**
 * Desliga o filtro de escritorio que o CODIGO poe nas consultas, para provar que o RLS do banco sozinho isola os escritorios.
 * <p>
 * Cada {@code ... escritorio_id = ?} que a aplicacao envia ao banco vira {@code (?::uuid is not null)}: a condicao some, mas o
 * numero de parametros continua o mesmo. O que sobra para proteger os dados e a politica de RLS. So o pool da aplicacao e
 * afetado (o do papel de sistema, que ignora o RLS por natureza, nao e um {@code DataSource} do contexto).
 * <p>
 * Importe com {@code @Import(NoCodeTenantFilter.class)} na classe de teste.
 */
@TestConfiguration(proxyBeanMethods = false)
public class NoCodeTenantFilter {

    private static final Pattern FILTER = Pattern.compile("(?i)\\b(?:\\w+\\.)?escritorio_id\\s*=\\s*\\?");

    /** Quantas condicoes foram removidas desde o inicio da JVM; os testes conferem que o desligamento esta mesmo acontecendo. */
    public static final AtomicLong REWRITTEN = new AtomicLong();

    /** Troca o filtro por uma condicao sempre verdadeira que consome o mesmo parametro. */
    public static String rewrite(String sql) {
        Matcher matcher = FILTER.matcher(sql);
        StringBuilder out = new StringBuilder();
        while (matcher.find()) {
            REWRITTEN.incrementAndGet();
            matcher.appendReplacement(out, Matcher.quoteReplacement("(?::uuid is not null)"));
        }
        matcher.appendTail(out);
        return out.toString();
    }

    @Bean
    static BeanPostProcessor tenantFilterOff() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String beanName) {
                if (bean instanceof DataSource dataSource && !(bean instanceof FilterlessDataSource)) {
                    return new FilterlessDataSource(dataSource);
                }
                return bean;
            }
        };
    }

    private static final class FilterlessDataSource extends DelegatingDataSource {

        FilterlessDataSource(DataSource target) {
            super(target);
        }

        @Override
        public Connection getConnection() throws SQLException {
            return wrap(super.getConnection());
        }

        @Override
        public Connection getConnection(String username, String password) throws SQLException {
            return wrap(super.getConnection(username, password));
        }

        private static Connection wrap(Connection target) {
            return (Connection) Proxy.newProxyInstance(Connection.class.getClassLoader(), new Class<?>[] {Connection.class},
                    (proxy, method, args) -> {
                        Object[] arguments = args;
                        if ((method.getName().equals("prepareStatement") || method.getName().equals("prepareCall"))
                                && arguments != null && arguments.length > 0 && arguments[0] instanceof String sql) {
                            arguments = arguments.clone();
                            arguments[0] = rewrite(sql);
                        }
                        try {
                            return method.invoke(target, arguments);
                        } catch (InvocationTargetException e) {
                            throw e.getCause();
                        }
                    });
        }
    }
}
