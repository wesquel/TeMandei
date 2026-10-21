package br.com.temandei.identity.internal;

import java.time.Clock;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.identity.InvitePolicy;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Desativar e reativar usuarios da equipe (so administradores). Desativar nao apaga: solicitacoes e convites apontam para a
 * pessoa. O usuario desativado perde as sessoes na hora, nao entra, nao recebe avisos e libera a vaga do plano; reativar
 * devolve tudo (e confere de novo se ha vaga). Nunca se desativa a si mesmo nem o ultimo administrador ativo.
 */
@Service
class UserAdminService {

    private final UserStore users;
    private final SessionService sessions;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final ObjectProvider<InvitePolicy> policy;

    UserAdminService(UserStore users, SessionService sessions, PlatformTransactionManager txManager, Clock clock,
                     ObjectProvider<InvitePolicy> policy) {
        this.users = users;
        this.sessions = sessions;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.policy = policy;
    }

    void deactivate(AuthenticatedUser admin, UUID targetId) {
        if (admin.userId().equals(targetId)) {
            throw ApiException.conflict("NAO_DESATIVAR_A_SI_MESMO", "Você não pode desativar a sua própria conta.");
        }
        TenantContext.runAs(EscritorioId.of(admin.escritorioId()), () -> tx.executeWithoutResult(status -> {
            UserRecord target = find(admin, targetId);
            if (!target.active()) {
                return; // ja estava desativado: repetir nao muda nada
            }
            if (target.papel() == br.com.temandei.identity.Papel.ADMIN && users.countActiveAdmins(admin.escritorioId()) <= 1) {
                throw ApiException.conflict("ULTIMO_ADMINISTRADOR", "O escritório precisa de pelo menos um administrador ativo.");
            }
            users.setDeactivated(admin.escritorioId(), targetId, clock.instant());
        }));
        sessions.revokeAllExcept(targetId, null);
    }

    void reactivate(AuthenticatedUser admin, UUID targetId) {
        TenantContext.runAs(EscritorioId.of(admin.escritorioId()), () -> tx.executeWithoutResult(status -> {
            UserRecord target = find(admin, targetId);
            if (target.active()) {
                return;
            }
            // reativar ocupa uma vaga do plano de novo
            policy.ifAvailable(p -> p.checkCanInvite(EscritorioId.of(admin.escritorioId()), null));
            users.setDeactivated(admin.escritorioId(), targetId, null);
        }));
    }

    /** 404 para quem nao e do escritorio (o RLS ja esconde; o filtro e a segunda barreira). */
    private UserRecord find(AuthenticatedUser admin, UUID targetId) {
        Optional<UserRecord> found = users.findById(admin.escritorioId(), targetId);
        return found.orElseThrow(() -> ApiException.notFound("USUARIO_NAO_ENCONTRADO", "Usuário não encontrado."));
    }
}
