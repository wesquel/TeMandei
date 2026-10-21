package br.com.temandei.templates.internal;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * O catalogo que o escritorio usa ao montar um modelo: itens guardados por ele, itens que ele ja usou e os itens de base. O
 * mesmo titulo aparece uma vez so, na ordem de preferencia guardado > ja usado > base. A busca ignora acento e maiuscula.
 */
@Service
class ItemBaseService {

    private static final TypeReference<List<String>> OPTIONS = new TypeReference<>() { };

    private final ItemBaseStore store;
    private final JsonMapper json;
    private final TransactionTemplate tx;

    ItemBaseService(ItemBaseStore store, JsonMapper json, PlatformTransactionManager txManager) {
        this.store = store;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
    }

    /**
     * @param category    nulo = todas; com categoria, os da categoria vem primeiro e "GERAL" depois
     * @param search      trecho do titulo ou da instrucao; nulo = sem filtro
     * @param suggestedOnly so os itens que a categoria traz marcados ao comecar um modelo (so da base)
     */
    List<ItemBaseView> list(UUID office, String category, String search, boolean suggestedOnly) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), () -> tx.execute(status -> {
            List<ItemBaseStore.Row> rows = new ArrayList<>();
            if (!suggestedOnly) {
                rows.addAll(store.own(office));
                rows.addAll(store.used(office));
            }
            List<ItemBaseStore.Row> base = store.base();
            rows.addAll(base.stream().filter(r -> !suggestedOnly || (r.sugerido() && r.categoria().equals(category))).toList());
            String needle = normalize(search);
            Set<String> seen = new HashSet<>();
            List<ItemBaseView> own = new ArrayList<>();
            List<ItemBaseView> inCategory = new ArrayList<>();
            List<ItemBaseView> rest = new ArrayList<>();
            for (ItemBaseStore.Row row : rows) {
                if (!seen.add(normalize(row.titulo()))) {
                    continue;
                }
                if (!matches(needle, row)) {
                    continue;
                }
                ItemBaseView view = view(row);
                if (!row.origem().equals("BASE")) {
                    own.add(view);
                } else if (category != null && category.equals(row.categoria())) {
                    inCategory.add(view);
                } else {
                    rest.add(view);
                }
            }
            List<ItemBaseView> out = new ArrayList<>(own);
            out.addAll(inCategory);
            out.addAll(rest);
            return out;
        }));
    }

    /** Cada palavra da busca precisa aparecer no titulo ou na instrucao (em qualquer ordem): "comprovante residencia" acha "Comprovante de residencia". */
    private static boolean matches(String needle, ItemBaseStore.Row row) {
        if (needle.isEmpty()) {
            return true;
        }
        String haystack = normalize(row.titulo()) + " " + normalize(row.instrucao());
        for (String word : needle.split("[ \t]+")) {
            if (!haystack.contains(word)) {
                return false;
            }
        }
        return true;
    }

    ItemBaseView saveOwn(UUID office, ItemInput item) {
        if (item.opcoesNaoSeAplica() != null && item.opcoesNaoSeAplica().size() > 6) {
            throw ApiException.badRequest("OPCOES_DEMAIS", "Use no máximo 6 opções de \"não se aplica\".");
        }
        UUID id = UUID.randomUUID();
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), () -> tx.execute(status -> {
            if (store.ownExists(office, item.titulo().trim())) {
                throw ApiException.conflict("ITEM_JA_GUARDADO", "Você já guardou um item com este título.");
            }
            store.insertOwn(office, id, item, json.writeValueAsString(clean(item.opcoesNaoSeAplica())));
            return store.own(office).stream().filter(r -> r.id().equals(id)).findFirst().map(this::view).orElseThrow();
        }));
    }

    void deleteOwn(UUID office, UUID id) {
        boolean deleted = TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), () -> tx.execute(status -> store.deleteOwn(office, id)));
        if (!deleted) {
            throw ApiException.notFound("ITEM_NAO_ENCONTRADO", "Item não encontrado.");
        }
    }

    private ItemBaseView view(ItemBaseStore.Row row) {
        return new ItemBaseView(row.id(), row.origem(), row.categoria(), row.titulo(), row.instrucao(), row.porQue(), row.exemplo(),
                row.tipo(), row.obrigatorio(), row.sensivel(), row.pedeArquivoSeSim(), json.readValue(row.opcoesJson(), OPTIONS),
                row.sugerido(), row.revisadoPorContador());
    }

    private static List<String> clean(List<String> options) {
        return options == null ? List.of() : options.stream().map(String::trim).filter(o -> !o.isEmpty()).distinct().toList();
    }

    static String normalize(String text) {
        if (text == null) {
            return "";
        }
        return Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).trim();
    }
}
