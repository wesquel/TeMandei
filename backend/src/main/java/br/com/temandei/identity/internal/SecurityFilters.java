package br.com.temandei.identity.internal;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.shared.tenant.TenantContext;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Define o escritorio da requisicao a partir do usuario da sessao, para o RLS. Sempre limpa o
 * contexto ao final: uma thread reaproveitada nunca herda o escritorio da requisicao anterior.
 * Sem usuario na sessao o contexto fica vazio e o banco devolve zero linhas.
 */
final class TenantContextFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        try {
            Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
            if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedUser user) {
                TenantContext.set(TenantContext.Scope.ofEscritorio(user.escritorioId()));
            } else {
                TenantContext.clear();
            }
            chain.doFilter(request, response);
        } finally {
            TenantContext.clear();
        }
    }
}

/** Forca a gravacao do cookie XSRF-TOKEN (o token do Spring Security e carregado so sob demanda). */
final class CsrfCookieFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        CsrfToken token = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
        if (token != null) {
            token.getToken();
        }
        chain.doFilter(request, response);
    }
}

/** Encerra a sessao que passou do tempo maximo absoluto, mesmo que o usuario continue ativo. */
final class AbsoluteSessionTimeoutFilter extends OncePerRequestFilter {

    /** Atributo da sessao com o instante (ISO-8601, pelo {@link Clock} da aplicacao) em que o usuario entrou. */
    static final String STARTED_AT = "temandei.session.startedAt";

    private final Clock clock;
    private final Duration maxAge;

    AbsoluteSessionTimeoutFilter(Clock clock, Duration maxAge) {
        this.clock = clock;
        this.maxAge = maxAge;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        HttpSession session = request.getSession(false);
        if (session != null) {
            Object started = session.getAttribute(STARTED_AT);
            Instant created = started instanceof String text ? Instant.parse(text)
                    : Instant.ofEpochMilli(session.getCreationTime());
            if (Duration.between(created, clock.instant()).compareTo(maxAge) > 0) {
                session.invalidate();
                SecurityContextHolder.clearContext();
            }
        }
        chain.doFilter(request, response);
    }
}
