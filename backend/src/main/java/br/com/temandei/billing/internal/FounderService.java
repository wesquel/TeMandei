package br.com.temandei.billing.internal;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import br.com.temandei.identity.FounderCodes;
import br.com.temandei.shared.web.ApiException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Os codigos de fundador: uma lista curta em {@code temandei.billing.founder-codes} (separados por virgula; vazio = ninguem entra como
 * fundador). Cada codigo vale para UM escritorio, e o uso fica gravado na tabela {@code fundador} (a chave primaria impede dois usos). Dar um
 * codigo por pessoa permite liberar os fundadores aos poucos e saber quem usou qual.
 */
@Component
class FounderService implements FounderCodes {

    private final Set<String> codes;
    private final BillingStore store;

    FounderService(@Value("${temandei.billing.founder-codes:}") String configured, BillingStore store) {
        this.codes = Arrays.stream(configured.split(",")).map(FounderService::normalize).filter(c -> !c.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
        this.store = store;
    }

    static String normalize(String code) {
        return code == null ? "" : code.trim().toUpperCase(Locale.ROOT);
    }

    /** O mesmo erro para "nao existe" e "ja foi usado": quem tenta adivinhar codigos nao descobre quais existem. */
    @Override
    public void check(String code) {
        String normalized = normalize(code);
        if (!codes.contains(normalized) || store.founderCodeUsed(normalized)) {
            throw ApiException.badRequest("CODIGO_FUNDADOR_INVALIDO", "Este código de fundador não é válido ou já foi usado.");
        }
    }

    /** Marca o codigo como usado por este escritorio. Falso se o codigo nao existe ou alguem o usou no meio tempo (vira cadastro comum). */
    boolean reserve(String code, UUID office) {
        String normalized = normalize(code);
        return codes.contains(normalized) && store.reserveFounder(normalized, office);
    }
}
