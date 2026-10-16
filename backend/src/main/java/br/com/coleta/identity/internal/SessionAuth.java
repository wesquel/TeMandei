package br.com.coleta.identity.internal;

import br.com.coleta.identity.AuthenticatedUser;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.stereotype.Component;

/**
 * Grava o usuario autenticado na sessao (Spring Session JDBC). Troca o identificador da sessao
 * a cada mudanca de nivel de autenticacao (login, 2FA), o que impede fixacao de sessao.
 */
@Component
class SessionAuth {

    private final SecurityContextRepository repository;
    private final SecurityContextHolderStrategy strategy = SecurityContextHolder.getContextHolderStrategy();

    SessionAuth(SecurityContextRepository repository) {
        this.repository = repository;
    }

    void establish(HttpServletRequest request, HttpServletResponse response, AuthenticatedUser user, AuthStage stage) {
        if (request.getSession(false) != null) {
            request.changeSessionId();
        }
        Authentication authentication = UsernamePasswordAuthenticationToken.authenticated(
                user, null, stage.authorities(user.papel()));
        SecurityContext context = strategy.createEmptyContext();
        context.setAuthentication(authentication);
        strategy.setContext(context);
        repository.saveContext(context, request, response);
    }

    void terminate(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        strategy.clearContext();
    }
}
