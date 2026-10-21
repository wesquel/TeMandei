package br.com.temandei.identity;

import br.com.temandei.shared.tenant.EscritorioId;

/**
 * Gancho para quem precisa poder vetar um convite de usuario (por exemplo, o limite de usuarios do plano, no modulo de cobranca).
 * O modulo de identidade nao conhece planos: ele so pergunta. Se houver implementacao, ela lanca {@code ApiException} para recusar.
 */
public interface InvitePolicy {

    /** @param email quem esta sendo convidado: reenviar o convite a ele nao ocupa uma vaga a mais */
    void checkCanInvite(EscritorioId office, String email);
}
