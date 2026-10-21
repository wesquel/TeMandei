package br.com.temandei.shared.tenant;

import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Escritorio (tenant) da thread atual. E lido pelo {@link TenantAwareTransactionManager} no inicio de
 * cada transacao e repassado ao Postgres ({@code app.escritorio_id}), onde as politicas de RLS o usam.
 * <p>
 * Sem contexto, o banco devolve zero linhas: a falha e sempre fechada.
 * <p>
 * Regra: o contexto e definido ANTES de abrir a transacao e nunca trocado dentro dela.
 */
public final class TenantContext {

    private static final ThreadLocal<Scope> CURRENT = new ThreadLocal<>();

    private TenantContext() {
    }

    /**
     * @param escritorioId escritorio da requisicao (nulo antes da autenticacao)
     * @param loginEmail   e-mail que esta tentando entrar; so permite ler a linha de {@code usuario}
     *                     com esse e-mail, para localizar a conta antes de saber o escritorio
     * @param lookupHash   hash SHA-256 de um token secreto (convite ou link de solicitacao); so permite ler a
     *                     linha da tabela cujo {@code token_hash} seja esse, para descobrir o escritorio
     *                     antes de abrir a transacao "de verdade" naquele escritorio
     */
    public record Scope(UUID escritorioId, String loginEmail, String lookupHash) {

        public Scope(UUID escritorioId, String loginEmail) {
            this(escritorioId, loginEmail, null);
        }

        public static Scope ofEscritorio(UUID escritorioId) {
            return new Scope(escritorioId, null, null);
        }

        public static Scope ofLogin(String email) {
            return new Scope(null, email == null ? null : email.trim().toLowerCase(), null);
        }

        public static Scope ofLookup(String tokenHash) {
            return new Scope(null, null, tokenHash);
        }
    }

    public static Optional<Scope> current() {
        return Optional.ofNullable(CURRENT.get());
    }

    public static void set(Scope scope) {
        CURRENT.set(scope);
    }

    public static void clear() {
        CURRENT.remove();
    }

    public static <T> T callWith(Scope scope, Supplier<T> action) {
        Scope previous = CURRENT.get();
        if (!scope.equals(previous) && TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException(
                    "O escritorio do contexto nao pode mudar dentro de uma transacao em andamento");
        }
        CURRENT.set(scope);
        try {
            return action.get();
        } finally {
            if (previous == null) {
                CURRENT.remove();
            } else {
                CURRENT.set(previous);
            }
        }
    }

    public static <T> T callAs(EscritorioId escritorioId, Supplier<T> action) {
        return callWith(Scope.ofEscritorio(escritorioId.value()), action);
    }

    public static void runAs(EscritorioId escritorioId, Runnable action) {
        callAs(escritorioId, () -> {
            action.run();
            return null;
        });
    }
}
