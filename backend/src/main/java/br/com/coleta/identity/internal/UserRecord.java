package br.com.coleta.identity.internal;

import java.time.Instant;
import java.util.UUID;

import br.com.coleta.identity.AuthenticatedUser;
import br.com.coleta.identity.Papel;

/** Linha da tabela {@code usuario}. */
record UserRecord(
        UUID id,
        UUID escritorioId,
        String nome,
        String email,
        String senhaHash,
        Papel papel,
        String segredo2fa,
        boolean totpConfirmado,
        Long ultimoPassoTotp,
        int tentativasFalhas,
        Instant bloqueadoAte,
        Instant emailVerificadoEm,
        Instant desativadoEm) {

    boolean active() {
        return desativadoEm == null;
    }

    boolean emailVerified() {
        return emailVerificadoEm != null;
    }

    AuthenticatedUser toPrincipal() {
        return new AuthenticatedUser(id, escritorioId, nome, email, papel);
    }

    boolean lockedAt(Instant now) {
        return bloqueadoAte != null && bloqueadoAte.isAfter(now);
    }
}
