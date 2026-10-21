package br.com.temandei.identity.internal;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Service;

/**
 * Sessoes ativas de um usuario (tela Seguranca): ver de onde ele esta logado, encerrar uma, encerrar as outras. O nome do usuario
 * na tabela de sessoes e o id dele ({@code AuthenticatedUser.getName}). O identificador real da sessao e o valor do cookie, entao
 * nunca sai da API: a tela recebe um identificador derivado (SHA-256 cortado) que so serve para pedir o encerramento.
 */
@Service
class SessionService {

    static final String IP = "temandei.session.ip";
    static final String DEVICE = "temandei.session.device";

    private final FindByIndexNameSessionRepository<? extends Session> repository;

    SessionService(FindByIndexNameSessionRepository<? extends Session> repository) {
        this.repository = repository;
    }

    record SessionInfo(String handle, String device, String ip, Instant startedAt, Instant lastAccess, boolean current) {
    }

    List<SessionInfo> list(UUID userId, String currentSessionId) {
        return repository.findByPrincipalName(userId.toString()).entrySet().stream()
                .map(e -> toInfo(e.getKey(), e.getValue(), currentSessionId))
                .sorted(Comparator.comparing(SessionInfo::current).reversed().thenComparing(SessionInfo::lastAccess, Comparator.reverseOrder()))
                .toList();
    }

    /** Encerra uma sessao do proprio usuario; falso se o identificador nao e de uma sessao dele (ou e a atual). */
    boolean revoke(UUID userId, String handle, String currentSessionId) {
        for (Map.Entry<String, ? extends Session> e : repository.findByPrincipalName(userId.toString()).entrySet()) {
            if (handleOf(e.getKey()).equals(handle) && !e.getKey().equals(currentSessionId)) {
                repository.deleteById(e.getKey());
                return true;
            }
        }
        return false;
    }

    /** Encerra todas as sessoes do usuario, menos a indicada (nulo = todas). Devolve quantas. */
    int revokeAllExcept(UUID userId, String keepSessionId) {
        int revoked = 0;
        for (String id : repository.findByPrincipalName(userId.toString()).keySet()) {
            if (!id.equals(keepSessionId)) {
                repository.deleteById(id);
                revoked++;
            }
        }
        return revoked;
    }

    private SessionInfo toInfo(String id, Session session, String currentSessionId) {
        Object device = session.getAttribute(DEVICE);
        Object ip = session.getAttribute(IP);
        Object started = session.getAttribute(AbsoluteSessionTimeoutFilter.STARTED_AT);
        return new SessionInfo(handleOf(id), device instanceof String s ? s : "Dispositivo desconhecido", ip instanceof String s ? s : "",
                started instanceof String s ? Instant.parse(s) : session.getCreationTime(), session.getLastAccessedTime(),
                id.equals(currentSessionId));
    }

    static String handleOf(String sessionId) {
        return Tokens.hash(sessionId).substring(0, 24);
    }

    /** "Chrome em Windows": o suficiente para a pessoa reconhecer o proprio aparelho. */
    static String describeDevice(String userAgent) {
        if (userAgent == null || userAgent.isBlank()) {
            return "Dispositivo desconhecido";
        }
        String browser = userAgent.contains("Edg/") ? "Edge" : userAgent.contains("OPR/") ? "Opera"
                : userAgent.contains("Firefox/") ? "Firefox" : userAgent.contains("Chrome/") || userAgent.contains("CriOS/") ? "Chrome"
                : userAgent.contains("Safari/") ? "Safari" : "Navegador";
        String os = userAgent.contains("Android") ? "Android" : userAgent.contains("iPhone") || userAgent.contains("iPad") ? "iOS"
                : userAgent.contains("Windows") ? "Windows" : userAgent.contains("Mac OS X") ? "macOS"
                : userAgent.contains("Linux") ? "Linux" : "";
        return os.isEmpty() ? browser : browser + " em " + os;
    }
}
