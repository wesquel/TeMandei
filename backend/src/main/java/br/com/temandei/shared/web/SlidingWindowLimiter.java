package br.com.temandei.shared.web;

import java.time.Clock;
import java.util.ArrayDeque;
import java.util.Iterator;
import java.util.Map;
import java.util.OptionalLong;
import java.util.concurrent.ConcurrentHashMap;

/** Janela deslizante em memoria: no maximo {@code limit} eventos por chave em {@code windowMillis}. */
final class SlidingWindowLimiter {

    private static final long IDLE_MILLIS = 10 * 60_000L;
    private static final int CLEANUP_EVERY = 2_000;

    private final Clock clock;
    private final Map<String, ArrayDeque<Long>> hits = new ConcurrentHashMap<>();
    private int sinceCleanup;

    SlidingWindowLimiter(Clock clock) {
        this.clock = clock;
    }

    /**
     * Registra um evento na chave, se couber.
     *
     * @return vazio se foi aceito; senao, quantos segundos esperar para tentar de novo
     */
    OptionalLong tryAcquire(String key, int limit, long windowMillis) {
        long now = clock.millis();
        ArrayDeque<Long> window = hits.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (window) {
            while (!window.isEmpty() && window.peekFirst() <= now - windowMillis) {
                window.pollFirst();
            }
            if (window.size() >= limit) {
                long retryMillis = window.peekFirst() + windowMillis - now;
                return OptionalLong.of(Math.max(1, (retryMillis + 999) / 1000));
            }
            window.addLast(now);
        }
        cleanupSometimes(now);
        return OptionalLong.empty();
    }

    private synchronized void cleanupSometimes(long now) {
        if (++sinceCleanup < CLEANUP_EVERY) {
            return;
        }
        sinceCleanup = 0;
        Iterator<Map.Entry<String, ArrayDeque<Long>>> it = hits.entrySet().iterator();
        while (it.hasNext()) {
            ArrayDeque<Long> window = it.next().getValue();
            synchronized (window) {
                if (window.isEmpty() || window.peekLast() < now - IDLE_MILLIS) {
                    it.remove();
                }
            }
        }
    }
}
