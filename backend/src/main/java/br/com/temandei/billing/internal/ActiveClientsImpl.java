package br.com.temandei.billing.internal;

import java.time.YearMonth;
import java.util.UUID;

import br.com.temandei.billing.ActiveClients;
import br.com.temandei.shared.tenant.EscritorioId;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class ActiveClientsImpl implements ActiveClients {

    private final JdbcClient jdbc;
    private final UsageService usage;

    ActiveClientsImpl(JdbcClient jdbc, UsageService usage) {
        this.jdbc = jdbc;
        this.usage = usage;
    }

    @Override
    public void register(EscritorioId escritorioId, UUID clientId, YearMonth month) {
        jdbc.sql("""
                        insert into cliente_ativo_mes (escritorio_id, competencia, cliente_id)
                        values (:e, :mes, :c) on conflict do nothing""")
                .param("e", escritorioId.value()).param("mes", month.toString()).param("c", clientId)
                .update();
        usage.afterActiveClient(escritorioId, month); // avisos de 80% e 100% da cota do mes
    }

    @Override
    public long count(EscritorioId escritorioId, YearMonth month) {
        return jdbc.sql("select count(*) from cliente_ativo_mes where escritorio_id = :e and competencia = :mes")
                .param("e", escritorioId.value()).param("mes", month.toString())
                .query(Long.class).single();
    }
}
