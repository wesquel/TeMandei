package br.com.temandei.templates;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.shared.tenant.EscritorioId;

/**
 * API publica do modulo de modelos para os demais modulos (a criacao de solicitacoes copia os itens de um modelo).
 * Enxerga os modelos do escritorio e a biblioteca global; o RLS esconde os de outros escritorios.
 */
public interface TemplateCatalog {

    Optional<Template> find(EscritorioId escritorioId, UUID templateId);

    record Template(UUID id, String nome, String descricao, int prazoPadraoDias, List<ReminderStep> sequenciaLembretes,
                    List<Item> itens) {
    }

    /**
     * @param instrucao como encontrar (um passo por linha); @param porQue por que o escritorio pede; @param exemplo exemplo
     *                  de resposta; @param opcoesNaoSeAplica motivos prontos que o cliente toca para marcar "nao se aplica"
     */
    record Item(UUID id, int ordem, String titulo, String instrucao, String porQue, String exemplo,
                List<String> opcoesNaoSeAplica, ItemType tipo, boolean obrigatorio, boolean sensivel,
                boolean pedeArquivoSeSim) {
    }

    /** {@code ref}: INICIO (dias depois da criacao) ou PRAZO (dias antes/depois do prazo). */
    record ReminderStep(String ref, int dias, boolean alertaContador) {
    }

    enum ItemType {
        ARQUIVO,
        TEXTO,
        VALOR,
        DATA,
        SIM_NAO
    }
}
