package br.com.temandei.identity.internal;

import java.time.Clock;

import br.com.temandei.identity.AuthenticatedUser;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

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
    private final Clock clock;
    private final SecurityContextHolderStrategy strategy = SecurityContextHolder.getContextHolderStrategy();

    SessionAuth(SecurityContextRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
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
        // O inicio da sessao vem do mesmo relogio que o filtro do tempo maximo usa (nao do relogio da JVM), para os dois
        // concordarem quando um teste controla o tempo.
        HttpSession session = request.getSession(false);
        if (session != null && session.getAttribute(AbsoluteSessionTimeoutFilter.STARTED_AT) == null) {
            session.setAttribute(AbsoluteSessionTimeoutFilter.STARTED_AT, clock.instant().toString());
        }
        if (session != null) {
            // de onde a pessoa entrou, para a tela de sessoes (o identificador real da sessao nunca e mostrado)
            session.setAttribute(SessionService.IP, request.getRemoteAddr());
            session.setAttribute(SessionService.DEVICE, SessionService.describeDevice(request.getHeader("User-Agent")));
        }
    }

    void terminate(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        strategy.clearContext();
    }
}
