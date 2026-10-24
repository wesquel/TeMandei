package br.com.temandei.identity.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * O cadastro de escritorio novo esta aberto a todos ou so a quem tem um codigo de fundador? Vem de
 * {@code temandei.signup.require-founder-code} (variavel {@code TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE}); sem a chave, o padrao e
 * FECHADO: esquecer de configurar nunca abre o cadastro por engano. Para chamar mais gente, troque para {@code false} e reinicie.
 * Convites de equipe (um administrador chamando um colega) e a entrada de quem ja tem conta nao passam por aqui.
 */
@Component
class SignupPolicy {

    private final boolean requireFounderCode;

    SignupPolicy(@Value("${temandei.signup.require-founder-code:true}") boolean requireFounderCode) {
        this.requireFounderCode = requireFounderCode;
    }

    boolean requiresFounderCode() {
        return requireFounderCode;
    }
}
