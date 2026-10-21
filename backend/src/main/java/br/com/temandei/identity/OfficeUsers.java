package br.com.temandei.identity;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.shared.tenant.EscritorioId;

/**
 * Usuarios do escritorio que recebem avisos da plataforma. Roda no contexto do tenant, como o {@code ClientDirectory}.
 */
public interface OfficeUsers {

    /** Quem quer saber, na hora, que um cliente terminou de enviar. */
    List<UserContact> forCompletionNotice(EscritorioId escritorioId);

    /** Quem quer o resumo diario das 8h. */
    List<UserContact> forDailySummary(EscritorioId escritorioId);

    /** Administradores: recebem o que nao pode ser silenciado (apagar arquivos, cancelamento). */
    List<UserContact> admins(EscritorioId escritorioId);

    /** Administradores que querem as dicas dos primeiros dias de uso (checklist e e-mails de onboarding). */
    List<UserContact> forOnboarding(EscritorioId escritorioId);

    Optional<UserContact> find(EscritorioId escritorioId, UUID userId);

    record UserContact(UUID id, String nome, String email) {
    }
}
