package br.com.temandei.shared.tenant;

import java.util.Objects;
import java.util.UUID;

/**
 * Identificador de escritorio (tenant). Todo metodo de repositorio recebe um {@code EscritorioId}
 * como parametro, a menos que seja marcado com {@link SystemScope}. A regra e verificada pelo ArchUnit.
 */
public record EscritorioId(UUID value) {

    public EscritorioId {
        Objects.requireNonNull(value, "value");
    }

    public static EscritorioId of(UUID value) {
        return new EscritorioId(value);
    }
}
