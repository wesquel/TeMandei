package br.com.temandei.templates.internal;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.templates.TemplateCatalog;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class TemplateCatalogImpl implements TemplateCatalog {

    private static final TypeReference<List<StoredStep>> STEPS = new TypeReference<>() { };
    private static final TypeReference<List<String>> OPTIONS = new TypeReference<>() { };

    private final TemplateStore store;
    private final TransactionTemplate tx;
    private final JsonMapper json;

    TemplateCatalogImpl(TemplateStore store, PlatformTransactionManager txManager, JsonMapper json) {
        this.store = store;
        this.tx = new TransactionTemplate(txManager);
        this.json = json;
    }

    @Override
    public Optional<Template> find(EscritorioId escritorioId, UUID templateId) {
        return tx.execute(status -> store.find(escritorioId.value(), templateId)
                .filter(row -> row.arquivadoEm() == null)
                .map(row -> new Template(row.id(), row.nome(), row.descricao(), row.prazoPadraoDias(),
                        json.readValue(row.sequenciaJson(), STEPS).stream()
                                .map(s -> new ReminderStep(s.ref(), s.dias(), Boolean.TRUE.equals(s.alertaContador())))
                                .toList(),
                        store.items(row.id()).stream()
                                .map(i -> new Item(i.id(), i.ordem(), i.titulo(), i.instrucao(), i.porQue(), i.exemplo(),
                                        json.readValue(i.opcoesJson(), OPTIONS), i.tipo(), i.obrigatorio(),
                                        i.sensivel(), i.pedeArquivoSeSim()))
                                .toList())));
    }
}
