package br.com.temandei.shared.web;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.OptionalLong;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Limita requisicoes por IP e por link, antes de qualquer outro filtro (inclusive o de seguranca), para que
 * tentativas em massa nao cheguem ao banco nem gastem CPU com hash de senha.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
class RateLimitFilter extends OncePerRequestFilter {

    private static final long WINDOW_MILLIS = 60_000L;
    private static final String PUBLIC_PREFIX = "/api/public/r/";

    private final RateLimitProperties properties;
    private final SlidingWindowLimiter limiter;

    RateLimitFilter(RateLimitProperties properties, Clock clock) {
        this.properties = properties;
        this.limiter = new SlidingWindowLimiter(clock);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !properties.enabled();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI();
        String ip = clientIp(request);
        OptionalLong blocked = OptionalLong.empty();

        if (path.startsWith(PUBLIC_PREFIX)) {
            String token = tokenOf(path);
            blocked = limiter.tryAcquire("pub-ip:" + ip, properties.publicPerIpPerMinute(), WINDOW_MILLIS);
            if (blocked.isEmpty()) {
                blocked = limiter.tryAcquire("pub-tok:" + token, properties.publicPerTokenPerMinute(), WINDOW_MILLIS);
            }
            if (blocked.isEmpty() && "POST".equals(request.getMethod()) && path.endsWith("/envios")) {
                blocked = limiter.tryAcquire("up-tok:" + token, properties.uploadsPerTokenPerMinute(), WINDOW_MILLIS);
            }
        } else if (path.startsWith("/api/operador/")) {
            blocked = limiter.tryAcquire("operador-ip:" + ip, properties.authPerIpPerMinute(), WINDOW_MILLIS);
        } else if (path.equals("/api/public/cadastro") || path.equals("/api/public/planos")) {
            blocked = limiter.tryAcquire("pub-meta-ip:" + ip, properties.publicPerIpPerMinute(), WINDOW_MILLIS);
        } else if (path.equals("/api/public/lista-de-espera")) {
            blocked = limiter.tryAcquire("wait-ip:" + ip, properties.authPerIpPerMinute(), WINDOW_MILLIS);
        } else if (path.equals("/api/auth/login") || path.equals("/api/auth/register")
                || path.startsWith("/api/convites/") || path.startsWith("/api/auth/senha/esqueci")
                || path.startsWith("/api/auth/senha/redefinir/") || path.startsWith("/api/auth/email/verificar/")
                || path.startsWith("/api/auth/email/trocar/")) {
            blocked = limiter.tryAcquire("auth-ip:" + ip, properties.authPerIpPerMinute(), WINDOW_MILLIS);
        } else if (path.startsWith("/api/storage/")) {
            blocked = limiter.tryAcquire("storage-ip:" + ip, properties.publicPerIpPerMinute() * 2, WINDOW_MILLIS);
        }

        if (blocked.isPresent()) {
            response.setStatus(429);
            response.setHeader("Retry-After", String.valueOf(blocked.getAsLong()));
            response.setContentType("application/problem+json;charset=UTF-8");
            response.getOutputStream().write(("{\"status\":429,\"code\":\"MUITAS_REQUISICOES\",\"detail\":"
                    + "\"Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.\"}")
                    .getBytes(StandardCharsets.UTF_8));
            return;
        }
        chain.doFilter(request, response);
    }

    private String clientIp(HttpServletRequest request) {
        if (properties.trustForwardedFor()) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                return forwarded.split(",")[0].trim();
            }
        }
        return request.getRemoteAddr();
    }

    /** O trecho depois de /api/public/r/: o token do link. */
    private static String tokenOf(String path) {
        String rest = path.substring(PUBLIC_PREFIX.length());
        int slash = rest.indexOf('/');
        return slash < 0 ? rest : rest.substring(0, slash);
    }
}
