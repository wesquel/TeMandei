package br.com.temandei.billing;

import java.time.YearMonth;
import java.util.UUID;

import br.com.temandei.shared.tenant.EscritorioId;

/**
 * Cliente ativo no mes (decisao 5): um cliente e ativo no mes se teve solicitacao criada ou ainda nao concluida
 * em algum momento do mes. Quem cria a solicitacao registra aqui; o limite por plano (semana 7) le esta contagem.
 */
public interface ActiveClients {

    /** Registra o cliente como ativo na competencia. Idempotente: registrar de novo nao muda nada. */
    void register(EscritorioId escritorioId, UUID clientId, YearMonth month);

    /** Quantos clientes diferentes foram ativos na competencia. */
    long count(EscritorioId escritorioId, YearMonth month);
}
