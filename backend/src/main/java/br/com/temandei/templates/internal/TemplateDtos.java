package br.com.temandei.templates.internal;

import java.util.List;
import java.util.UUID;

import br.com.temandei.templates.TemplateCatalog.ItemType;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

record ItemInput(
        @NotBlank(message = "Todo item precisa de um título.") @Size(max = 200, message = "O título do item é longo demais.")
        String titulo,
        @Size(max = 1500, message = "A instrução do item é longa demais.") String instrucao,
        @Size(max = 300, message = "O \"por que pedimos\" é longo demais.") String porQue,
        @Size(max = 300, message = "O exemplo é longo demais.") String exemplo,
        @Size(max = 6, message = "Use no máximo 6 opções de \"não se aplica\".") List<String> opcoesNaoSeAplica,
        @NotNull(message = "Escolha o tipo do item.") ItemType tipo,
        Boolean obrigatorio,
        Boolean sensivel,
        Boolean pedeArquivoSeSim) {
}

record ReminderStepInput(
        @NotNull @Pattern(regexp = "INICIO|PRAZO", message = "A referência do lembrete deve ser INICIO ou PRAZO.") String ref,
        @Min(value = -30, message = "O lembrete pode sair até 30 dias antes do prazo.")
        @Max(value = 90, message = "O lembrete pode sair até 90 dias depois.") int dias,
        boolean alertaContador) {
}

record ModelInput(
        @NotBlank(message = "Informe o nome do modelo.") @Size(max = 120, message = "O nome do modelo é longo demais.")
        String nome,
        @Size(max = 500, message = "A descrição é longa demais.") String descricao,
        String categoria,
        @Min(value = 1, message = "O prazo padrão deve ser de pelo menos 1 dia.")
        @Max(value = 90, message = "O prazo padrão pode ser de até 90 dias.") int prazoPadraoDias,
        @Size(max = 10, message = "Use no máximo 10 lembretes.") List<@Valid ReminderStepInput> sequenciaLembretes,
        Boolean revisadoPorContador,
        @NotNull(message = "Informe os itens do modelo.")
        @Size(min = 1, max = 100, message = "O modelo precisa de 1 a 100 itens.") List<@Valid ItemInput> itens) {
}

/** Forma gravada no banco (jsonb): {@code alertaContador} pode faltar, entao e um Boolean. */
record StoredStep(String ref, int dias, Boolean alertaContador) {
}

record ItemView(UUID id, int ordem, String titulo, String instrucao, String porQue, String exemplo,
                List<String> opcoesNaoSeAplica, String tipo, boolean obrigatorio, boolean sensivel,
                boolean pedeArquivoSeSim) {
}

record ReminderStepView(String ref, int dias, boolean alertaContador) {
}

record ModelView(UUID id, String nome, String descricao, String categoria, int prazoPadraoDias,
                 List<ReminderStepView> sequenciaLembretes, boolean revisadoPorContador, boolean somenteLeitura,
                 boolean arquivado, UUID origemId, List<ItemView> itens) {
}

record ModelSummaryView(UUID id, String nome, String descricao, String categoria, int prazoPadraoDias, int totalItens,
                        boolean revisadoPorContador, boolean somenteLeitura, boolean arquivado) {
}

/** Um item pronto do catalogo. {@code origem}: BASE (global), PROPRIO (guardado pelo escritorio) ou USADO (ja usado em um modelo dele). */
record ItemBaseView(UUID id, String origem, String categoria, String titulo, String instrucao, String porQue, String exemplo,
                    String tipo, boolean obrigatorio, boolean sensivel, boolean pedeArquivoSeSim, List<String> opcoesNaoSeAplica,
                    boolean sugerido, boolean revisadoPorContador) {
}
