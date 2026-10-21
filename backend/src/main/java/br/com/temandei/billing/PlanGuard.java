package br.com.temandei.billing;

import java.time.YearMonth;
import java.util.UUID;

import br.com.temandei.shared.tenant.EscritorioId;

/**
 * Porta de acesso e de limites por plano para os demais modulos. Todos os metodos lancam {@code ApiException} (409) com o motivo
 * em portugues quando a acao nao pode acontecer.
 * <ul>
 *   <li>Assinatura atrasada ou cancelada: o escritorio so le e exporta (nada novo e criado, nenhum lembrete sai).</li>
 *   <li>Clientes ativos no mes (decisao 5): aviso a 80% e 100%, tolerancia de 10%; acima disso so bloqueia cliente NOVO no mes.</li>
 *   <li>Usuarios e armazenamento: aviso a 80% e 100%, bloqueio acima de 110%.</li>
 * </ul>
 */
public interface PlanGuard {

    /** A assinatura permite criar coisas novas (trial ou ativa)? */
    boolean isWritable(EscritorioId office);

    void requireWritable(EscritorioId office);

    /** Dias que faltam do teste gratis (arredondados para cima); vazio quando o escritorio nao esta mais no teste. */
    java.util.OptionalInt trialDaysLeft(EscritorioId office);

    /** Antes de criar uma solicitacao: a assinatura vale e o cliente cabe na cota de clientes ativos do mes. */
    void checkNewRequest(EscritorioId office, UUID clientId, YearMonth month);

    /** Antes de convidar mais um usuario. */
    void checkCanAddUser(EscritorioId office);

    /** Antes de aceitar mais {@code additionalBytes} de arquivos. */
    void checkCanStore(EscritorioId office, long additionalBytes);
}
