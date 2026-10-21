package br.com.temandei.templates.internal;

import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;
import br.com.temandei.templates.TemplateCatalog.ItemType;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class TemplateService {

    static final String DEFAULT_SEQUENCE = """
            [{"ref":"INICIO","dias":0},{"ref":"INICIO","dias":2},{"ref":"PRAZO","dias":-1},
             {"ref":"PRAZO","dias":0},{"ref":"PRAZO","dias":1},{"ref":"PRAZO","dias":3,"alertaContador":true}]""";
    private static final Set<String> CATEGORIES =
            Set.of("IRPF", "FECHAMENTO_MENSAL", "ADMISSAO", "ABERTURA_EMPRESA", "OUTRO");
    private static final TypeReference<List<StoredStep>> STEPS = new TypeReference<>() { };
    private static final TypeReference<List<String>> OPTIONS = new TypeReference<>() { };
    static final int OPTION_MIN = 3;
    static final int OPTION_MAX = 80;

    private final TemplateStore store;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final JsonMapper json;

    TemplateService(TemplateStore store, PlatformTransactionManager txManager, Clock clock, JsonMapper json) {
        this.store = store;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.json = json;
    }

    // ------------------------------------------------------------------ consulta

    List<ModelSummaryView> list(UUID office, boolean includeArchived) {
        return inOffice(office, () -> tx.execute(status ->
                store.listOwn(office, includeArchived).stream().map(TemplateService::summary).toList()));
    }

    List<ModelSummaryView> library(UUID office) {
        return inOffice(office, () -> tx.execute(status ->
                store.listLibrary().stream().map(TemplateService::summary).toList()));
    }

    ModelView get(UUID office, UUID id) {
        return inOffice(office, () -> tx.execute(status -> view(office, id)));
    }

    // ------------------------------------------------------------------- escrita

    ModelView create(UUID office, ModelInput input) {
        Validated data = validate(input);
        UUID id = UUID.randomUUID();
        return inOffice(office, () -> tx.execute(status -> {
            store.insert(office, id, data.nome(), data.descricao(), data.categoria(), input.prazoPadraoDias(),
                    data.sequenceJson(), Boolean.TRUE.equals(input.revisadoPorContador()), null);
            saveItems(office, id, input.itens());
            return view(office, id);
        }));
    }

    ModelView update(UUID office, UUID id, ModelInput input) {
        Validated data = validate(input);
        return inOffice(office, () -> tx.execute(status -> {
            requireEditable(office, id);
            store.update(office, id, data.nome(), data.descricao(), data.categoria(), input.prazoPadraoDias(),
                    data.sequenceJson(), Boolean.TRUE.equals(input.revisadoPorContador()));
            store.deleteItems(office, id);
            saveItems(office, id, input.itens());
            return view(office, id);
        }));
    }

    /** Copia um modelo do escritorio ou da biblioteca. A copia e sempre do escritorio e pode ser editada. */
    ModelView duplicate(UUID office, UUID sourceId) {
        UUID id = UUID.randomUUID();
        return inOffice(office, () -> tx.execute(status -> {
            TemplateStore.ModelRow source = require(office, sourceId);
            String name = source.global() ? source.nome() : truncate(source.nome() + " (cópia)", 120);
            store.insert(office, id, name, source.descricao(), source.categoria(), source.prazoPadraoDias(),
                    source.sequenciaJson(), false, source.id());
            store.copyItems(office, source.id(), id);
            return view(office, id);
        }));
    }

    ModelView archive(UUID office, UUID id) {
        return inOffice(office, () -> tx.execute(status -> {
            requireEditable(office, id);
            store.setArchived(office, id, clock.instant());
            return view(office, id);
        }));
    }

    ModelView restore(UUID office, UUID id) {
        return inOffice(office, () -> tx.execute(status -> {
            requireEditable(office, id);
            store.setArchived(office, id, null);
            return view(office, id);
        }));
    }

    // ------------------------------------------------------------------- apoio

    private void saveItems(UUID office, UUID modelId, List<ItemInput> items) {
        for (int i = 0; i < items.size(); i++) {
            ItemInput item = items.get(i);
            if (Boolean.TRUE.equals(item.pedeArquivoSeSim()) && item.tipo() != ItemType.SIM_NAO) {
                throw ApiException.badRequest("ITEM_INVALIDO", "Só um item do tipo sim/não pode pedir arquivo.");
            }
            store.insertItem(office, modelId, i + 1, item, json.writeValueAsString(cleanOptions(item.opcoesNaoSeAplica())));
        }
    }

    /** Tira espacos e repeticoes e confere o tamanho: o texto vira o motivo gravado quando o cliente toca na opcao. */
    private static List<String> cleanOptions(List<String> options) {
        if (options == null) {
            return List.of();
        }
        List<String> clean = new java.util.ArrayList<>();
        for (String option : options) {
            String text = option == null ? "" : option.trim().replaceAll("\\s+", " ");
            if (text.isEmpty() || clean.stream().anyMatch(o -> o.equalsIgnoreCase(text))) {
                continue;
            }
            if (text.length() < OPTION_MIN || text.length() > OPTION_MAX) {
                throw ApiException.badRequest("OPCAO_INVALIDA",
                        "Cada opção de \"não se aplica\" deve ter de " + OPTION_MIN + " a " + OPTION_MAX + " caracteres.");
            }
            clean.add(text);
        }
        return clean;
    }

    private ModelView view(UUID office, UUID id) {
        TemplateStore.ModelRow row = require(office, id);
        List<ItemView> items = store.items(id).stream()
                .map(i -> new ItemView(i.id(), i.ordem(), i.titulo(), i.instrucao(), i.porQue(), i.exemplo(),
                        json.readValue(i.opcoesJson(), OPTIONS), i.tipo().name(), i.obrigatorio(), i.sensivel(),
                        i.pedeArquivoSeSim()))
                .toList();
        return new ModelView(row.id(), row.nome(), row.descricao(), row.categoria(), row.prazoPadraoDias(),
                steps(row.sequenciaJson()), row.revisadoPorContador(), row.global(), row.arquivadoEm() != null,
                row.origemId(), items);
    }

    private TemplateStore.ModelRow require(UUID office, UUID id) {
        return store.find(office, id).orElseThrow(
                () -> ApiException.notFound("MODELO_NAO_ENCONTRADO", "Modelo não encontrado."));
    }

    /** Modelos da biblioteca sao somente leitura: para mudar, copie para o escritorio. */
    private TemplateStore.ModelRow requireEditable(UUID office, UUID id) {
        TemplateStore.ModelRow row = require(office, id);
        if (row.global()) {
            throw ApiException.forbidden("MODELO_SOMENTE_LEITURA",
                    "Os modelos da biblioteca não podem ser alterados. Use \"Usar este modelo\" para criar a sua cópia.");
        }
        return row;
    }

    private Validated validate(ModelInput input) {
        String category = input.categoria() == null || input.categoria().isBlank()
                ? "OUTRO" : input.categoria().trim().toUpperCase(Locale.ROOT);
        if (!CATEGORIES.contains(category)) {
            throw ApiException.badRequest("CATEGORIA_INVALIDA", "Categoria inválida.");
        }
        String sequence = DEFAULT_SEQUENCE;
        if (input.sequenciaLembretes() != null && !input.sequenciaLembretes().isEmpty()) {
            for (ReminderStepInput step : input.sequenciaLembretes()) {
                if (step.ref().equals("INICIO") && step.dias() < 0) {
                    throw ApiException.badRequest("LEMBRETE_INVALIDO",
                            "Um lembrete contado a partir da criação não pode ter dias negativos.");
                }
            }
            sequence = json.writeValueAsString(input.sequenciaLembretes().stream()
                    .map(s -> new ReminderStepView(s.ref(), s.dias(), s.alertaContador())).toList());
        }
        String description = input.descricao() == null || input.descricao().isBlank() ? null : input.descricao().trim();
        return new Validated(input.nome().trim(), description, category, sequence);
    }

    private List<ReminderStepView> steps(String sequenceJson) {
        return json.readValue(sequenceJson, STEPS).stream()
                .map(s -> new ReminderStepView(s.ref(), s.dias(), Boolean.TRUE.equals(s.alertaContador()))).toList();
    }

    private static ModelSummaryView summary(TemplateStore.ModelRow row) {
        return new ModelSummaryView(row.id(), row.nome(), row.descricao(), row.categoria(), row.prazoPadraoDias(),
                row.totalItens(), row.revisadoPorContador(), row.global(), row.arquivadoEm() != null);
    }

    private static String truncate(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max);
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }

    private record Validated(String nome, String descricao, String categoria, String sequenceJson) {
    }
}
