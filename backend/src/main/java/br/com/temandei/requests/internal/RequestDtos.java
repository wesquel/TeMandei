package br.com.temandei.requests.internal;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

// ------------------------------------------------------------------ entrada (escritorio)

record CreateRequestInput(
        @NotNull(message = "Escolha o cliente.") UUID clienteId,
        UUID contatoId,
        @NotNull(message = "Escolha o modelo.") UUID modeloId,
        @Size(max = 200, message = "O título é longo demais.") String titulo,
        LocalDate prazo,
        /** Itens OPCIONAIS do modelo que entram no pedido ao cliente; nulo = todos. Os demais ficam disponiveis para solicitar depois. */
        List<UUID> opcionaisIncluidos,
        /** Lembretes automaticos por e-mail seguindo a sequencia do modelo; nulo = ligados. Falso nasce pausado. */
        Boolean lembretesAutomaticos) {
}

/** Novo prazo da solicitacao; o motivo e opcional e fica na trilha. */
record DeadlineInput(
        @NotNull(message = "Informe o novo prazo.") LocalDate prazo,
        @Size(max = 300, message = "O motivo é longo demais (até 300 caracteres).") String motivo) {
}

/** Encerrar sem concluir: o motivo e obrigatorio e fica na trilha. */
record CloseInput(
        @NotBlank(message = "Conte por que a solicitação está sendo encerrada.")
        @Size(min = 3, max = 300, message = "Explique em poucas palavras (3 a 300 caracteres).") String motivo) {
}

/** Reabrir uma solicitacao encerrada; o prazo e obrigatorio se o atual ja passou. */
record ReopenInput(LocalDate prazo) {
}

/** Aviso ao cliente: um item (ou, sem {@code itemId}, tudo o que falta) e o link: um novo, o atual (conferido) ou nenhum. */
record NoticeInput(UUID itemId, @Size(max = 500, message = "O link é longo demais.") String link, Boolean novoLink) {
}

// ------------------------------------------------------------------- entrada (cliente final)

record StartUploadInput(
        @NotBlank(message = "Informe o nome do arquivo.") @Size(max = 255, message = "O nome do arquivo é longo demais.")
        String nome,
        @Positive(message = "O arquivo está vazio.") long tamanho) {
}

record AnswerInput(
        @Size(max = 4000, message = "A resposta é longa demais.") String texto,
        BigDecimal valor,
        LocalDate data,
        Boolean simNao) {
}

record CorrectionInput(
        @NotBlank(message = "Conte o que precisa ser corrigido.")
        @Size(min = 3, max = 300, message = "Explique em poucas palavras (3 a 300 caracteres).") String motivo) {
}

record NotApplicableInput(
        @NotBlank(message = "Conte por que não se aplica.")
        @Size(min = 3, max = 300, message = "Explique em poucas palavras (3 a 300 caracteres).") String motivo) {
}

// ------------------------------------------------------------------------ saida

record Progress(int obrigatoriosConcluidos, int obrigatoriosTotal, int itensConcluidos, int itensTotal) {
}

record FileView(UUID id, String nome, String tipo, long tamanho, String status, Instant enviadoEm,
                String duplicadoDeItem) {
}

record ItemView(UUID id, int ordem, String titulo, String instrucao, String porQue, String exemplo,
                List<String> opcoesNaoSeAplica, String tipo, boolean obrigatorio, boolean solicitado,
                boolean sensivel, boolean pedeArquivoSeSim, String status, String respostaTexto, BigDecimal respostaValor,
                LocalDate respostaData, Boolean respostaSimNao, String motivoNaoSeAplica, String motivoCorrecao,
                /** Quem aceitou (ou pediu correcao) e quando; so preenchido enquanto o item esta aceito ou em correcao. */
                String decididoPor, Instant decididoEm, List<FileView> arquivos) {
}

/** {@code atorNome}: o nome do usuario do escritorio que fez (nulo para o cliente e o sistema). */
record EventView(String tipo, String ator, Instant criadoEm, String atorNome, Map<String, Object> detalhes) {
}

record RequestView(UUID id, String titulo, LocalDate prazo, String status, boolean atrasada,
                   /** Atrasada ha dias_parada dias ou mais (configuracao do escritorio): continua atrasada, mas e tratada como parada. */
                   boolean parada, UUID clienteId, String clienteNome,
                   UUID contatoId, String contatoNome, Instant criadoEm, Instant completaEm,
                   /** Quando e por que o escritorio encerrou sem concluir (nulos se nao esta encerrada). */
                   Instant encerradaEm, String encerradaMotivo, boolean linkAtivo,
                   Instant linkExpiraEm, Progress progresso, List<ItemView> itens, List<EventView> eventos,
                   boolean lembretesPausados, List<ReminderView> lembretes,
                   /** Quando os arquivos serao apagados pela retencao (nulo se ja foram) e quando foram. */
                   Instant apagarEm, Instant arquivosApagadosEm) {
}

/** Um passo da sequencia de lembretes: quando sai (ou saiu) e em que pe esta. */
record ReminderView(int ordem, String referencia, int dias, Instant programadoPara, String status, String motivo) {
}

record PauseInput(@NotNull(message = "Informe se os lembretes ficam pausados.") Boolean pausados) {
}

/** Texto pronto e link wa.me para o contador mandar pelo WhatsApp (nada e enviado automaticamente). */
record WhatsAppLinkView(String telefone, String mensagem, String url) {
}

/** Resposta da criacao e da renovacao: o link so existe aqui, porque o banco guarda apenas o hash do token. */
record RequestWithLink(RequestView solicitacao, String link, Instant linkExpiraEm) {
}

record RequestSummaryView(UUID id, String titulo, String clienteNome, LocalDate prazo, String status, boolean atrasada,
                          boolean parada, int obrigatoriosConcluidos, int obrigatoriosTotal, Instant criadoEm) {
}

record RequestPage(List<RequestSummaryView> itens, long total, int pagina, int tamanho) {
}

// ---------------------------------------------------------------- saida (cliente final)

record PublicFileView(UUID id, String nome, long tamanho) {
}

record PublicItemView(UUID id, int ordem, String titulo, String instrucao, String porQue, String exemplo,
                      List<String> opcoesNaoSeAplica, String tipo, boolean obrigatorio,
                      boolean sensivel, boolean pedeArquivoSeSim, String status, String respostaTexto,
                      BigDecimal respostaValor, LocalDate respostaData, Boolean respostaSimNao,
                      String motivoNaoSeAplica, String motivoCorrecao, List<PublicFileView> arquivos) {
}

record UploadLimits(long tamanhoMaximoBytes, List<String> extensoes, int arquivosPorItem) {
}

record PublicRequestView(String escritorioNome, boolean escritorioTemLogo, String titulo, LocalDate prazo, String status,
                         String clienteNome, String contatoNome, Progress progresso, List<PublicItemView> itens,
                         UploadLimits limites,
                         /** Dias de retencao do escritorio e a data em que os arquivos desta solicitacao serao apagados. */
                         int retencaoDias, Instant apagarEm, boolean arquivosApagados) {
}

record UploadTarget(String url, String metodo, Map<String, String> cabecalhos, Instant expiraEm) {
}

record UploadStarted(UUID arquivoId, UploadTarget upload) {
}

/** Link curto e temporario para baixar um arquivo; o download e sempre como anexo. */
record DownloadView(String url, Instant expiraEm, String nome) {
}

// ---------------------------------------------------------------------------- painel "Hoje"

/** {@code atrasadas} so tem as recentes; as que passaram de dias_parada dias estao em {@code paradas}. */
record TodayCounts(int venceHoje, int atrasadas, int paraRevisar, int emAndamento, int paradas) {
}

/** @param urgencia ATRASADA, REVISAR, HOJE ou PRAZO; @param dias dias ate o prazo (negativo = atrasada) */
record TodayItem(UUID id, String titulo, String clienteNome, LocalDate prazo, String status, String urgencia, int dias,
                 int obrigatoriosConcluidos, int obrigatoriosTotal) {
}

record TodayView(TodayCounts contagem, List<TodayItem> precisaDeVoce, long totalSolicitacoes) {
}
