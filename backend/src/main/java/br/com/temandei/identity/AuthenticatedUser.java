package br.com.temandei.identity;

import java.io.Serializable;
import java.security.Principal;
import java.util.UUID;

/**
 * Usuario autenticado, guardado na sessao (o Spring Session JDBC serializa este objeto).
 * Os demais modulos o obtem por {@link CurrentUser}.
 * <p>
 * Implementa {@link Principal} para que o nome na tabela de sessoes (coluna de 100 caracteres) seja o
 * id do usuario, e nao o {@code toString()} do record. O {@code toString()} tambem nao expoe e-mail
 * nem nome, para que nao vazem em logs.
 */
public record AuthenticatedUser(UUID userId, UUID escritorioId, String nome, String email, Papel papel)
        implements Serializable, Principal {

    @Override
    public String getName() {
        return userId.toString();
    }

    @Override
    public String toString() {
        return "AuthenticatedUser[userId=" + userId + ", escritorioId=" + escritorioId + ", papel=" + papel + "]";
    }
}
