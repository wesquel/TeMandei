package br.com.coleta.billing.internal;

import java.time.YearMonth;
import java.util.UUID;

import br.com.coleta.billing.ActiveClients;
import br.com.coleta.shared.tenant.EscritorioId;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class ActiveClientsImpl implements ActiveClients {

    private final JdbcClient jdbc;

    ActiveClientsImpl(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void register(EscritorioId escritorioId, UUID clientId, YearMonth month) {
        jdbc.sql("""
                        insert into cliente_ativo_mes (escritorio_id, competencia, cliente_id)
                        values (:e, :mes, :c) on conflict do nothing""")
                .param("e", escritorioId.value()).param("mes", month.toString()).param("c", clientId)
                .update();
    }

    @Override
    public long count(EscritorioId escritorioId, YearMonth month) {
        return jdbc.sql("select count(*) from cliente_ativo_mes where escritorio_id = :e and competencia = :mes")
                .param("e", escritorioId.value()).param("mes", month.toString())
                .query(Long.class).single();
    }
}
