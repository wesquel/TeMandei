package br.com.coleta.identity.internal;

import java.util.List;

import br.com.coleta.identity.Papel;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/**
 * Em que ponto do login a sessao esta. Uma sessao so recebe as permissoes do papel (ROLE_*) depois
 * de concluir o 2FA; antes disso ela so alcanca os endpoints do proprio 2FA.
 */
enum AuthStage {
    /** Senha correta e 2FA ja ativo: falta digitar o codigo. */
    MFA_REQUIRED("MFA_VERIFY_PENDING"),
    /** Administrador sem 2FA: precisa ativar antes de usar o sistema. */
    MFA_SETUP_REQUIRED("MFA_SETUP_PENDING"),
    /** Autenticacao completa. */
    FULL(null);

    static final String AUTHORITY_VERIFY = "MFA_VERIFY_PENDING";
    static final String AUTHORITY_SETUP = "MFA_SETUP_PENDING";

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

    static AuthStage fromAuthorities(java.util.Collection<? extends GrantedAuthority> authorities) {
        for (GrantedAuthority authority : authorities) {
            if (AUTHORITY_VERIFY.equals(authority.getAuthority())) {
                return MFA_REQUIRED;
            }
            if (AUTHORITY_SETUP.equals(authority.getAuthority())) {
                return MFA_SETUP_REQUIRED;
            }
        }
        return FULL;
    }
}
