package br.com.temandei.identity.internal;

import java.util.Collection;
import java.util.List;

import br.com.temandei.identity.Papel;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/**
 * Em que ponto do login a sessao esta. O 2FA e opcional (ADR 0012): so quem ativou passa pela etapa do
 * codigo. Uma sessao so recebe as permissoes do papel (ROLE_*) depois de concluir essa etapa; antes
 * disso ela so alcanca o endpoint que valida o codigo.
 */
enum AuthStage {
    /** Senha correta e 2FA ativo: falta digitar o codigo. */
    MFA_REQUIRED("MFA_VERIFY_PENDING"),
    /** Autenticacao completa. */
    FULL(null);

    static final String AUTHORITY_VERIFY = "MFA_VERIFY_PENDING";

    private final String pendingAuthority;

    AuthStage(String pendingAuthority) {
        this.pendingAuthority = pendingAuthority;
    }

    List<GrantedAuthority> authorities(Papel papel) {
        if (pendingAuthority != null) {
            return List.of(new SimpleGrantedAuthority(pendingAuthority));
        }
        return List.of(new SimpleGrantedAuthority("ROLE_" + papel.name()));
    }

    /** Texto enviado ao front. */
    String apiStatus() {
        return this == FULL ? "OK" : name();
    }

    static AuthStage fromAuthorities(Collection<? extends GrantedAuthority> authorities) {
        for (GrantedAuthority authority : authorities) {
            if (AUTHORITY_VERIFY.equals(authority.getAuthority())) {
                return MFA_REQUIRED;
            }
        }
        return FULL;
    }
}
