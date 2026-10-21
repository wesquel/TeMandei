package br.com.temandei.shared.tenant;

import static org.assertj.core.api.Assertions.assertThat;

import br.com.temandei.support.NoCodeTenantFilter;

import org.junit.jupiter.api.Test;

import org.springframework.context.annotation.Import;

/**
 * A MESMA suite de acesso cruzado, com o filtro de escritorio do codigo desligado: so o RLS do banco separa os escritorios.
 * Se um dia alguem esquecer o filtro numa consulta nova, este e o teste que mostra que o banco segura.
 */
@Import(NoCodeTenantFilter.class)
class CrossAccessWithoutCodeFilterIntegrationTest extends CrossAccessSuite {

    @Test
    void theCodeFilterIsReallySwitchedOff() {
        long before = NoCodeTenantFilter.REWRITTEN.get();
        // qualquer leitura de cliente passa por uma consulta com o filtro de escritorio
        var office = br.com.temandei.support.TestOffices.newOffice(port);
        office.api().get("/api/clientes");
        assertThat(NoCodeTenantFilter.REWRITTEN.get()).as("condicoes de escritorio removidas das consultas").isGreaterThan(before);
    }

    @Test
    void theRewriterKeepsParameterCountAndOnlyRemovesTheOfficePredicate() {
        assertThat(NoCodeTenantFilter.rewrite("select * from cliente c where c.escritorio_id = ? and c.id = ?"))
                .isEqualTo("select * from cliente c where (?::uuid is not null) and c.id = ?");
        assertThat(NoCodeTenantFilter.rewrite("insert into cliente (id, escritorio_id, nome) values (?, ?, ?)"))
                .isEqualTo("insert into cliente (id, escritorio_id, nome) values (?, ?, ?)");
        assertThat(NoCodeTenantFilter.rewrite("select 1 from x where id = ?")).isEqualTo("select 1 from x where id = ?");
    }
}
