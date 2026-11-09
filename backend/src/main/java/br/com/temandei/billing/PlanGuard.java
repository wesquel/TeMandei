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
 *   <li>Usuarios: aviso a 80% e 100%, bloqueio acima de 110%.</li>
 *   <li>Armazenamento (ADR 0039): aviso a 80% e 100%; o cliente final nunca e barrado; acima de 150% o escritorio nao cria solicitacao nova.</li>
 * </ul>
 */
public interface PlanGuard {

    /** A assinatura permite criar coisas novas (trial ou ativa)? */
    boolean isWritable(EscritorioId office);

    void requireWritable(EscritorioId office);

    /** Dias que faltam do teste gratis (arredondados para cima); vazio quando o escritorio nao esta mais no teste. */
    java.util.OptionalInt trialDaysLeft(EscritorioId office);

    /**
     * Antes de criar uma solicitacao: a assinatura vale, o cliente cabe na cota de clientes ativos do mes e o armazenamento do escritorio
     * nao passou de 150% do plano (acima disso, so nao da para criar solicitacoes novas ate liberar espaco; quem esta enviando continua).
     */
    void checkNewRequest(EscritorioId office, UUID clientId, YearMonth month);

    /** Antes de convidar mais um usuario. */
    void checkCanAddUser(EscritorioId office);

    /**
     * Quando o cliente final envia mais {@code additionalBytes} de arquivos. <b>Nunca recusa</b>: o armazenamento e um limite "mole"
     * (ADR 0039) e o cliente final nao e barrado por conta do plano do escritorio. So avisa os administradores a 80% e a 100%. Quem
     * trava, bem acima do limite, e a criacao de solicitacoes novas ({@link #checkNewRequest}).
     */
    void registerStorage(EscritorioId office, long additionalBytes);
}
