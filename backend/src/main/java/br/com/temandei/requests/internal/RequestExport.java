package br.com.temandei.requests.internal;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import br.com.temandei.files.FileStorage;
import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.requests.internal.StateMachines.ItemStatus;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Exportacao de uma solicitacao: o ZIP com os arquivos e o protocolo em PDF. Os dois deixam um registro na trilha com quem
 * pediu. O ZIP e montado em streaming (um arquivo por vez, buffer de 64 KB), entao um pedido de centenas de MB nao pesa na
 * memoria do servidor, e nenhuma conexao com o banco fica aberta enquanto o arquivo e enviado.
 */
@Service
class RequestExport {

    private static final int BUFFER = 64 * 1024;
    private static final int FOLDER_MAX = 80;
    private static final int NAME_MAX = 100;
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyy-MM");
    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    /** Um arquivo que vai para o ZIP: o caminho dentro dele e onde buscar os bytes. */
    record ZipItem(String path, String storageKey, Instant time, boolean compressible) {
    }

    /** Tudo o que o streaming precisa, lido antes de comecar a enviar. */
    record ZipPlan(String downloadName, String answers, List<ZipItem> files) {
    }

    private final RequestStore store;
    private final RetentionStore retentionStore;
    private final ReminderStore reminderStore;
    private final RequestSupport support;
    private final FileStorage storage;
    private final ProtocolPdf protocolPdf;
    private final TransactionTemplate tx;
    private final Clock clock;

    RequestExport(RequestStore store, RetentionStore retentionStore, ReminderStore reminderStore, RequestSupport support,
                  FileStorage storage, ProtocolPdf protocolPdf, PlatformTransactionManager txManager, Clock clock) {
        this.store = store;
        this.retentionStore = retentionStore;
        this.reminderStore = reminderStore;
        this.support = support;
        this.storage = storage;
        this.protocolPdf = protocolPdf;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    // --------------------------------------------------------------------------------------------- ZIP

    ZipPlan planZip(AuthenticatedUser user, UUID id, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = require(office, id);
            List<RequestStore.ItemRow> items = store.items(office, id);
            Map<UUID, RequestStore.ItemRow> byId = new java.util.HashMap<>();
            items.forEach(i -> byId.put(i.id(), i));

            String folder = ExportNames.clean(request.clienteNome(), FOLDER_MAX) + "/"
                    + MONTH.format(request.prazo()) + " " + ExportNames.clean(request.titulo(), FOLDER_MAX);
            ExportNames names = new ExportNames();
            List<ZipItem> files = new ArrayList<>();
            for (RequestStore.FileRow file : store.files(office, id)) {
                RequestStore.ItemRow item = byId.get(file.itemId());
                if (item == null || file.duplicadoDe() != null) {
                    continue; // item que o cliente nao recebeu, ou arquivo repetido (o original ja entra)
                }
                String base = String.format("%02d %s", item.ordem(), ExportNames.clean(item.titulo(), NAME_MAX));
                String name = names.unique(folder, base, ExportNames.extension(file.nome(), file.tipo()));
                files.add(new ZipItem(folder + "/" + name, file.chave(), file.concluidoEm() != null ? file.concluidoEm()
                        : file.criadoEm(), compressible(file.tipo())));
            }
            String answers = answersText(request, items);
            if (files.isEmpty() && answers == null) {
                throw ApiException.conflict("NADA_PARA_EXPORTAR", "Esta solicitação ainda não tem arquivos nem respostas para exportar.");
            }
            support.event(office, id, "ZIP_BAIXADO", "USUARIO:" + user.userId(), ip, Map.of("arquivos", files.size()));
            String downloadName = ExportNames.clean(request.clienteNome() + " - " + request.titulo(), 120) + ".zip";
            return new ZipPlan(downloadName, answers == null ? null : answers, files);
        }));
    }

    /** Escreve o ZIP em {@code out}, um arquivo por vez. Arquivo que sumiu do armazenamento e avisado dentro do ZIP. */
    void streamZip(ZipPlan plan, OutputStream out) throws IOException {
        List<String> missing = new ArrayList<>();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            zip.setLevel(Deflater.BEST_SPEED);
            if (plan.answers() != null) {
                String folder = plan.files().isEmpty() ? "" : plan.files().get(0).path().substring(0, plan.files().get(0).path().lastIndexOf('/') + 1);
                addText(zip, folder + "00 Respostas.txt", plan.answers());
            }
            byte[] buffer = new byte[BUFFER];
            for (ZipItem item : plan.files()) {
                InputStream in;
                try {
                    in = storage.open(item.storageKey());
                } catch (RuntimeException e) {
                    missing.add(item.path());
                    continue;
                }
                try (in) {
                    ZipEntry entry = new ZipEntry(item.path());
                    entry.setTime(item.time().toEpochMilli());
                    zip.setLevel(item.compressible() ? Deflater.BEST_SPEED : Deflater.NO_COMPRESSION);
                    zip.putNextEntry(entry);
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        zip.write(buffer, 0, read);
                    }
                    zip.closeEntry();
                }
            }
            if (!missing.isEmpty()) {
                addText(zip, "LEIAME - arquivos não encontrados.txt",
                        "Estes arquivos não foram encontrados no armazenamento e ficaram de fora:\n\n- " + String.join("\n- ", missing) + "\n");
            }
        }
    }

    private static void addText(ZipOutputStream zip, String path, String text) throws IOException {
        zip.setLevel(Deflater.BEST_SPEED);
        zip.putNextEntry(new ZipEntry(path));
        zip.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        zip.closeEntry();
    }

    /** PDF, imagens e planilhas ja vem comprimidos: tentar comprimir de novo so gasta CPU. */
    private static boolean compressible(String mediaType) {
        return mediaType == null || !(mediaType.equals("application/pdf") || mediaType.startsWith("image/")
                || mediaType.contains("openxmlformats") || mediaType.contains("zip"));
    }

    /** As respostas que nao sao arquivo (texto, valor, data, sim/nao), uma por linha, ou nulo se nao houver nenhuma. */
    private String answersText(RequestStore.RequestRow request, List<RequestStore.ItemRow> items) {
        StringBuilder text = new StringBuilder();
        for (RequestStore.ItemRow item : items) {
            String answer = answerOf(item);
            if (answer != null) {
                text.append(String.format("%02d %s: %s%n", item.ordem(), item.titulo(), answer));
            }
        }
        if (text.isEmpty()) {
            return null;
        }
        return request.titulo() + " — " + request.clienteNome() + "\nRespostas do cliente\n\n" + text;
    }

    /** O texto da resposta de um item que nao e arquivo; nulo se nao houve resposta. Compartilhado com o protocolo. */
    static String answerOf(RequestStore.ItemRow item) {
        if (item.status().equals(ItemStatus.NAO_SE_APLICA.name())) {
            return "não se aplica" + (item.motivoNaoSeAplica() == null ? "" : " (" + item.motivoNaoSeAplica() + ")");
        }
        return switch (item.tipo()) {
            case "TEXTO" -> item.respostaTexto() == null || item.respostaTexto().isBlank() ? null : item.respostaTexto();
            case "VALOR" -> item.respostaValor() == null ? null : money(item.respostaValor());
            case "DATA" -> item.respostaData() == null ? null : item.respostaData().format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
            case "SIM_NAO" -> item.respostaSimNao() == null ? null : (item.respostaSimNao() ? "sim" : "não");
            default -> null;
        };
    }

    private static String money(BigDecimal value) {
        return "R$ " + java.text.NumberFormat.getNumberInstance(java.util.Locale.forLanguageTag("pt-BR")).format(value);
    }

    // ------------------------------------------------------------------------------------- protocolo

    record Protocol(String downloadName, byte[] pdf) {
    }

    Protocol protocol(AuthenticatedUser user, UUID id, String ip) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            RequestStore.RequestRow request = require(office, id);
            ZoneId zone = store.officeZone(office);
            ProtocolPdf.Data data = new ProtocolPdf.Data(
                    store.officeName(office), logoOf(office), request, retentionStore.lifecycle(office, id),
                    store.items(office, id), store.protocolFiles(office, id), reminderStore.remindersOf(office, id),
                    store.events(office, id), store.userNames(office, actorIds(store.events(office, id))), zone, clock.instant());
            byte[] pdf = protocolPdf.render(data);
            support.event(office, id, "PROTOCOLO_BAIXADO", "USUARIO:" + user.userId(), ip, Map.of());
            return new Protocol(ExportNames.clean("Protocolo - " + request.clienteNome() + " - " + request.titulo(), 120) + ".pdf", pdf);
        }));
    }

    private byte[] logoOf(UUID office) {
        String key = store.logoKey(office);
        if (key == null) {
            return null;
        }
        try (InputStream in = storage.open(key)) {
            return in.readAllBytes();
        } catch (IOException | RuntimeException e) {
            return null; // o protocolo sai sem logo, nunca deixa de sair por causa dele
        }
    }

    private static java.util.Set<UUID> actorIds(List<RequestStore.EventRow> events) {
        java.util.Set<UUID> ids = new java.util.HashSet<>();
        for (RequestStore.EventRow e : events) {
            if (e.ator() != null && e.ator().startsWith("USUARIO:")) {
                try {
                    ids.add(UUID.fromString(e.ator().substring("USUARIO:".length())));
                } catch (IllegalArgumentException ignored) {
                    // ator fora do padrao: aparece como veio
                }
            }
        }
        return ids;
    }

    // ----------------------------------------------------------------------------------------- apoio

    private RequestStore.RequestRow require(UUID office, UUID id) {
        return store.findRequest(office, id).orElseThrow(
                () -> ApiException.notFound("SOLICITACAO_NAO_ENCONTRADA", "Solicitação não encontrada."));
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }

    static String when(Instant instant, ZoneId zone) {
        return instant == null ? "—" : DATE_TIME.format(instant.atZone(zone));
    }

    static String day(LocalDate date) {
        return date == null ? "—" : date.format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
    }
}
