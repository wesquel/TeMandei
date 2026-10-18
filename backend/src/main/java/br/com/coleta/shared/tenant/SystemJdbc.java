package br.com.coleta.shared.tenant;

import javax.sql.DataSource;

import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * Acesso ao banco com o papel {@code coleta_system} (ignora o RLS), reservado aos jobs que precisam ENXERGAR todos os
 * escritorios, como "quais escritorios tem lembrete vencido". Quem usa deve marcar o metodo com {@link SystemScope} e devolver
 * so identificadores: o trabalho de verdade roda depois, escritorio por escritorio, com o papel sem privilegio e o RLS ligado.
 * <p>
 * Fica de fora do {@code DataSource} principal de proposito: nenhuma requisicao de usuario chega a ele.
 */
public final class SystemJdbc {

    private final JdbcClient client;

    SystemJdbc(DataSource dataSource) {
        this.client = JdbcClient.create(dataSource);
    }

    public JdbcClient client() {
        return client;
    }
}
