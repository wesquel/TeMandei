package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import javax.imageio.ImageIO;

import br.com.temandei.files.FileStorage;
import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestFiles;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openpdf.text.pdf.PdfReader;
import org.openpdf.text.pdf.parser.PdfTextExtractor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

/**
 * Semana 6: ZIP com nomes padronizados, protocolo em PDF, retencao (aviso 7 dias antes e exclusao do disco e do banco), limpeza
 * de envios abandonados, configuracoes do escritorio (horario dos lembretes, logo) e cancelamento com exclusao total. O tempo
 * e controlado por {@link MutableClock}, como nos testes de lembrete.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import({RecordingEmailConfig.class, LifecycleIntegrationTest.TestClock.class})
class LifecycleIntegrationTest extends PostgresTestBase {

    private static final Instant T0 = Instant.parse("2026-10-19T15:00:00Z"); // segunda, 12h em Sao Paulo

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock lifecycleClock() {
            return new MutableClock(T0);
        }
    }

    @LocalServerPort
    int port;

    @Autowired
    MutableClock clock;

    @Autowired
    NotificationEngine engine;

    @Autowired
    FileStorage storage;

    @BeforeEach
    void backToMonday() {
        clock.set(T0);
    }

    // ------------------------------------------------------------------------------------ montagem

    private record Scenario(Office office, UUID officeId, String clientId, String templateId, String requestId, String token,
                            Map<String, String> itemIds) {
    }

    private static Map<String, Object> item(String title, String type, boolean required, boolean sensitive) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("titulo", title);
        item.put("instrucao", "Instrução de " + title);
        item.put("tipo", type);
        item.put("obrigatorio", required);
        item.put("sensivel", sensitive);
        return item;
    }

    /** Nomes com caracteres que o Windows recusa e duas entradas iguais depois de limpas, para provar a sanitizacao. */
    private Scenario scenario(String clientName) {
        Office office = TestOffices.newOffice(port);
        ApiClient.Response template = office.api().post("/api/modelos", Map.of("nome", "Fechamento " + UUID.randomUUID(),
                "categoria", "FECHAMENTO_MENSAL", "prazoPadraoDias", 7, "itens", List.of(
                        item("Extrato: banco <1>", "ARQUIVO", true, false), item("Regime", "TEXTO", true, false),
                        item("CPF do sócio", "TEXTO", true, true), item("Foto do balcão", "ARQUIVO", false, false))));
        assertThat(template.status()).as(template.raw()).isEqualTo(201);
        ApiClient.Response client = office.api().post("/api/clientes", Map.of("nome", clientName, "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Sr. João", "email", "cli-" + UUID.randomUUID() + "@teste.com"))));
        assertThat(client.status()).as(client.raw()).isEqualTo(201);
        ApiClient.Response request = office.api().post("/api/solicitacoes", Map.of("clienteId", client.text("id"),
                "modeloId", template.text("id"), "lembretesAutomaticos", false));
        assertThat(request.status()).as(request.raw()).isEqualTo(201);
        Map<String, String> ids = new LinkedHashMap<>();
        request.body().path("solicitacao").path("itens").forEach(i -> ids.put(i.path("titulo").asString(""), i.path("id").asString("")));
        String link = request.text("link");
        return new Scenario(office, officeId(office.officeName()), client.text("id"), template.text("id"),
                request.body().path("solicitacao").path("id").asString(""), link.substring(link.lastIndexOf('/') + 1), ids);
    }

    private ApiClient.Response sendFile(Scenario s, String itemTitle, String name, byte[] content) {
        ApiClient client = new ApiClient(port);
        String base = "/api/public/r/" + s.token() + "/itens/" + s.itemIds().get(itemTitle);
        ApiClient.Response started = client.post(base + "/envios", Map.of("nome", name, "tamanho", content.length));
        assertThat(started.status()).as(started.raw()).isEqualTo(201);
        String contentType = started.body().path("upload").path("cabecalhos").path("Content-Type").asString("");
        assertThat(client.putBytes(started.body().path("upload").path("url").asString(""), content, contentType).status())
                .isIn(200, 201, 204);
        return client.post(base + "/envios/" + started.body().path("arquivoId").asString("") + "/concluir", null);
    }

    private ApiClient.Response answer(Scenario s, String itemTitle, String text) {
        return new ApiClient(port).put("/api/public/r/" + s.token() + "/itens/" + s.itemIds().get(itemTitle) + "/resposta",
                Map.of("texto", text));
    }

    /** Extrato (2 arquivos), regime, CPF: tudo o que e obrigatorio. */
    private void fillRequired(Scenario s) {
        assertThat(sendFile(s, "Extrato: banco <1>", "extrato janeiro.pdf", TestFiles.pdf("a-" + s.requestId())).status()).isEqualTo(200);
        assertThat(sendFile(s, "Extrato: banco <1>", "extrato janeiro.pdf", TestFiles.pdf("b-" + s.requestId())).status()).isEqualTo(200);
        assertThat(answer(s, "Regime", "Simples Nacional").status()).isEqualTo(200);
        assertThat(answer(s, "CPF do sócio", "123.456.789-09").status()).isEqualTo(200);
    }

    private void conclude(Scenario s) {
        assertThat(s.office().api().post("/api/solicitacoes/" + s.requestId() + "/aceitar-todos", Map.of()).status()).isEqualTo(200);
        ApiClient.Response done = s.office().api().post("/api/solicitacoes/" + s.requestId() + "/concluir", Map.of());
        assertThat(done.status()).as(done.raw()).isEqualTo(200);
    }

    private void login(Office office) {
        assertThat(office.api().post("/api/auth/login", Map.of("email", office.email(), "senha", TestOffices.PASSWORD)).status())
                .isEqualTo(200);
    }

    private void at(String instant) {
        clock.set(Instant.parse(instant));
    }

    private void run(Scenario s) {
        engine.processOffice(s.officeId());
    }

    private static List<EmailMessage> mailTo(String address) {
        return RecordingEmailConfig.SENT.stream().filter(m -> m.to().equalsIgnoreCase(address)).toList();
    }

    private static Map<String, Object> settings(int retentionDays, int start, int end) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("nome", "Escritório Teste");
        body.put("fuso", "America/Sao_Paulo");
        body.put("diasRetencao", retentionDays);
        body.put("lembreteInicio", start);
        body.put("lembreteFim", end);
        return body;
    }

    private Map<String, byte[]> unzip(byte[] zip) throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                entries.put(entry.getName(), in.readAllBytes());
            }
        }
        return entries;
    }

    private String pdfText(byte[] pdf) throws IOException {
        PdfReader reader = new PdfReader(pdf);
        try {
            PdfTextExtractor extractor = new PdfTextExtractor(reader);
            StringBuilder text = new StringBuilder();
            for (int page = 1; page <= reader.getNumberOfPages(); page++) {
                text.append(extractor.getTextFromPage(page)).append('\n');
            }
            return text.toString();
        } finally {
            reader.close();
        }
    }

    // --------------------------------------------------------------------------------- banco (sistema)

    private <T> T query(String sql, SqlReader<T> reader, Object... args) {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            try (ResultSet rs = ps.executeQuery()) {
                return reader.read(rs);
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    private void execute(String sql, Object... args) {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            ps.executeUpdate();
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    private interface SqlReader<T> {
        T read(ResultSet rs) throws SQLException;
    }

    private int count(String sql, Object... args) {
        return query(sql, rs -> {
            rs.next();
            return rs.getInt(1);
        }, args);
    }

    private UUID officeId(String name) {
        return query("select id from escritorio where nome = ?", rs -> {
            rs.next();
            return rs.getObject(1, UUID.class);
        }, name);
    }

    private List<String> storageKeys(Scenario s) {
        return query("select chave from arquivo where solicitacao_id = ?", rs -> {
            List<String> keys = new ArrayList<>();
            while (rs.next()) {
                keys.add(rs.getString(1));
            }
            return keys;
        }, UUID.fromString(s.requestId()));
    }

    // ============================================================================================ ZIP

    @Test
    void theZipHasStandardNamesSanitizedAndWithoutCollisions() throws IOException {
        Scenario s = scenario("Padaria A/B: Pão*");
        fillRequired(s);

        HttpResponse<byte[]> response = s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/zip");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Content-Type")).hasValue("application/zip");
        assertThat(response.headers().firstValue("Content-Disposition").orElse("")).startsWith("attachment;").contains(".zip");
        Map<String, byte[]> entries = unzip(response.body());
        String folder = "Padaria A B Pão/2026-10 ";
        assertThat(entries.keySet()).hasSize(3)
                .anySatisfy(n -> assertThat(n).startsWith(folder).endsWith("/01 Extrato banco 1.pdf"))
                .anySatisfy(n -> assertThat(n).startsWith(folder).endsWith("/01 Extrato banco 1 (2).pdf"))
                .anySatisfy(n -> assertThat(n).endsWith("/00 Respostas.txt"));
        assertThat(entries.keySet()).allSatisfy(n -> assertThat(n).doesNotContain(":", "*", "<", ">", "\\", "//"));
        String answers = new String(entries.entrySet().stream().filter(e -> e.getKey().endsWith("Respostas.txt")).findFirst()
                .orElseThrow().getValue(), StandardCharsets.UTF_8);
        assertThat(answers).contains("02 Regime: Simples Nacional").contains("03 CPF do sócio: 123.456.789-09");
        entries.entrySet().stream().filter(e -> e.getKey().endsWith(".pdf"))
                .forEach(e -> assertThat(new String(e.getValue(), 0, 5, StandardCharsets.US_ASCII)).isEqualTo("%PDF-"));

        login(s.office());
        assertThat(s.office().api().get("/api/solicitacoes/" + s.requestId()).body().path("eventos").valueStream()
                .map(e -> e.path("tipo").asString("")).toList()).contains("ZIP_BAIXADO");
    }

    @Test
    void anEmptyRequestHasNothingToExportAndOnlyTheOwnOfficeCanExport() throws IOException {
        Scenario s = scenario("Cliente vazio");
        Scenario other = scenario("Outro cliente");

        ApiClient.Response empty = new ApiClient(port).get("/api/solicitacoes/" + s.requestId() + "/zip");
        assertThat(empty.status()).as("sem login").isEqualTo(401);
        HttpResponse<byte[]> nothing = s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/zip");
        assertThat(nothing.statusCode()).isEqualTo(409);
        assertThat(new String(nothing.body(), StandardCharsets.UTF_8)).contains("NADA_PARA_EXPORTAR");
        assertThat(other.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/zip").statusCode())
                .as("a solicitacao de outro escritorio nao existe para este").isEqualTo(404);
        assertThat(other.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/protocolo.pdf").statusCode()).isEqualTo(404);
    }

    // ===================================================================================== protocolo

    @Test
    void theProtocolPdfMatchesTheTimelineAndHidesSensitiveAnswers() throws IOException {
        Scenario s = scenario("Mercado Central");
        fillRequired(s);
        conclude(s);

        HttpResponse<byte[]> response = s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/protocolo.pdf");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Content-Type")).hasValue("application/pdf");
        String text = pdfText(response.body());
        assertThat(text).contains("Protocolo de solicitação", "Mercado Central", "Concluída", "Extrato: banco <1>", "extrato janeiro.pdf")
                .contains("SHA-256", "Resposta: Simples Nacional")
                .contains("Nenhum item obrigatório pendente")
                .contains("Solicitação criada", "Arquivo enviado", "Cliente terminou de enviar", "Solicitação concluída");
        assertThat(text).as("dado sensivel nao e impresso").doesNotContain("123.456.789-09").contains("dado sensível");

        // a linha do tempo do PDF tem tantos eventos quanto a trilha no momento da emissao
        login(s.office());
        int trail = s.office().api().get("/api/solicitacoes/" + s.requestId()).body().path("eventos").size();
        assertThat(text).contains((trail - 1) + " evento(s) registrados"); // a tela ja inclui o PROTOCOLO_BAIXADO que o PDF nao tinha
    }

    @Test
    void theProtocolShowsWhatIsStillPendingBeforeTheClientFinishes() throws IOException {
        Scenario s = scenario("Cliente pendente");
        assertThat(answer(s, "Regime", "MEI").status()).isEqualTo(200);

        String text = pdfText(s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/protocolo.pdf").body());

        assertThat(text).contains("Em andamento", "2 item(ns) obrigatório(s) pendente(s)", "nada recebido");
    }

    // ===================================================================================== retencao

    @Test
    void filesAreDeletedFromDiskAndDatabaseAfterRetentionWithAWarningSevenDaysBefore() throws IOException {
        Scenario s = scenario("Padaria Retenção");
        assertThat(s.office().api().put("/api/escritorio", settings(30, 8, 20)).status()).isEqualTo(200);
        fillRequired(s);
        conclude(s); // concluida em T0: os arquivos duram ate T0 + 30 dias (18/11)
        List<String> keys = storageKeys(s);
        assertThat(keys).hasSize(2);
        assertThat(keys).allSatisfy(k -> assertThat(storage.stat(k)).isPresent());
        String apagarEm = query("select apagar_em from solicitacao where id = ?", rs -> {
            rs.next();
            return rs.getTimestamp(1).toInstant().toString();
        }, UUID.fromString(s.requestId()));
        assertThat(apagarEm).isEqualTo("2026-11-18T15:00:00Z");

        // 22 dias depois: ainda cedo para avisar
        at("2026-11-10T15:00:00Z");
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().contains("serão apagados"))).isEmpty();

        // 23 dias: faltam 7, o administrador e avisado uma unica vez
        at("2026-11-11T15:00:00Z");
        run(s);
        run(s);
        List<EmailMessage> warnings = mailTo(s.office().email()).stream().filter(m -> m.subject().contains("serão apagados em 18/11/2026")).toList();
        assertThat(warnings).hasSize(1);
        assertThat(warnings.get(0).textBody()).contains("30 dias", "Padaria Retenção").contains("/solicitacoes/" + s.requestId());
        assertThat(keys).allSatisfy(k -> assertThat(storage.stat(k)).as("ainda existem").isPresent());

        // no dia: apagados do disco e marcados no banco; nome, tamanho e hash ficam para o protocolo
        at("2026-11-18T16:00:00Z");
        run(s);
        assertThat(keys).allSatisfy(k -> assertThat(storage.stat(k)).as("apagados do disco").isEmpty());
        assertThat(count("select count(*) from arquivo where solicitacao_id = ? and status = 'REMOVIDO' and apagado_em is not null "
                + "and nome_original is not null and sha256 is not null", UUID.fromString(s.requestId()))).isEqualTo(2);
        assertThat(count("select count(*) from solicitacao where id = ? and arquivos_apagados_em is not null",
                UUID.fromString(s.requestId()))).isEqualTo(1);
        assertThat(count("select count(*) from evento where solicitacao_id = ? and tipo = 'ARQUIVOS_APAGADOS'",
                UUID.fromString(s.requestId()))).isEqualTo(1);

        // o protocolo permanece e conta o que aconteceu; o ZIP so tem as respostas
        login(s.office());
        JsonNodeView view = new JsonNodeView(s.office().api().get("/api/solicitacoes/" + s.requestId()).body());
        assertThat(view.deletedAt()).isNotBlank();
        String text = pdfText(s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/protocolo.pdf").body());
        assertThat(text).contains("extrato janeiro.pdf", "apagado em", "Arquivos apagados pela retenção", "apagados em 18/11/2026");
        Map<String, byte[]> zip = unzip(s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/zip").body());
        assertThat(zip.keySet()).hasSize(1).allSatisfy(n -> assertThat(n).endsWith("Respostas.txt"));

        // repetir a passada nao apaga nem registra de novo
        run(s);
        assertThat(count("select count(*) from evento where solicitacao_id = ? and tipo = 'ARQUIVOS_APAGADOS'",
                UUID.fromString(s.requestId()))).isEqualTo(1);
    }

    private record JsonNodeView(tools.jackson.databind.JsonNode body) {
        String deletedAt() {
            return body.path("arquivosApagadosEm").asString("");
        }
    }

    @Test
    void changingTheRetentionDaysRecalculatesTheDeletionDate() {
        Scenario s = scenario("Cliente prazo");
        // sem conclusao, vale o prazo (26/10) + dias de retencao (padrao 90)
        assertThat(count("select count(*) from solicitacao where id = ? and apagar_em::date = date '2027-01-24'",
                UUID.fromString(s.requestId()))).isEqualTo(1);

        assertThat(s.office().api().put("/api/escritorio", settings(30, 8, 20)).status()).isEqualTo(200);

        assertThat(count("select count(*) from solicitacao where id = ? and apagar_em::date = date '2026-11-25'",
                UUID.fromString(s.requestId()))).isEqualTo(1);
        assertThat(s.office().api().put("/api/escritorio", settings(3, 8, 20)).status()).as("minimo de 7 dias").isEqualTo(400);
    }

    @Test
    void anUploadThatNeverFinishedIsCleanedUpAfterADay() {
        Scenario s = scenario("Cliente abandonou");
        ApiClient client = new ApiClient(port);
        ApiClient.Response started = client.post("/api/public/r/" + s.token() + "/itens/" + s.itemIds().get("Foto do balcão") + "/envios",
                Map.of("nome", "foto.jpg", "tamanho", 1000));
        assertThat(started.status()).isEqualTo(201);
        UUID fileId = UUID.fromString(started.body().path("arquivoId").asString(""));
        String key = query("select chave from arquivo where id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, fileId);
        storage.put(key, new byte[1000]);
        // o banco carimba criado_em com a hora real; o teste usa a hora do relogio controlado
        execute("update arquivo set criado_em = ? where id = ?", java.sql.Timestamp.from(T0), fileId);

        at("2026-10-20T14:00:00Z"); // 23h depois
        run(s);
        assertThat(count("select count(*) from arquivo where id = ? and status = 'ENVIANDO'", fileId)).isEqualTo(1);

        at("2026-10-20T16:00:00Z"); // mais de um dia
        run(s);
        assertThat(count("select count(*) from arquivo where id = ? and status = 'REMOVIDO'", fileId)).isEqualTo(1);
        assertThat(storage.stat(key)).isEmpty();
    }

    // ============================================================================ configuracoes e logo

    @Test
    void theOfficeCanChooseTheReminderWindowAndSettingsAreValidated() {
        Scenario s = scenario("Cliente janela");
        ApiClient.Response current = s.office().api().get("/api/escritorio");
        assertThat(current.status()).isEqualTo(200);
        assertThat(current.body().path("diasRetencao").asInt()).isEqualTo(90);
        assertThat(current.body().path("lembreteInicio").asInt()).isEqualTo(8);
        assertThat(current.body().path("temLogo").asBoolean(true)).isFalse();

        assertThat(s.office().api().put("/api/escritorio", settings(90, 18, 10)).status()).as("fim antes do inicio").isEqualTo(400);
        assertThat(s.office().api().put("/api/escritorio", settings(366, 8, 20)).status()).as("retencao acima de 365 dias").isEqualTo(400);
        assertThat(s.office().api().put("/api/escritorio", settings(3650, 8, 20)).status()).as("o antigo teto de 3650 nao vale mais").isEqualTo(400);
        assertThat(s.office().api().put("/api/escritorio", settings(6, 8, 20)).status()).as("retencao abaixo de 7 dias").isEqualTo(400);
        ApiClient.Response top = s.office().api().put("/api/escritorio", settings(365, 8, 20));
        assertThat(top.status()).as("365 dias e o maximo e vale").isEqualTo(200);
        assertThat(top.body().path("diasRetencao").asInt()).isEqualTo(365);
        Map<String, Object> badZone = settings(90, 8, 20);
        badZone.put("fuso", "Marte/Olimpo");
        assertThat(s.office().api().put("/api/escritorio", badZone).status()).isEqualTo(400);
        Map<String, Object> badMail = settings(90, 8, 20);
        badMail.put("responderPara", "isso-nao-e-email");
        assertThat(s.office().api().put("/api/escritorio", badMail).status()).isEqualTo(400);

        Map<String, Object> window = settings(90, 10, 18);
        window.put("remetenteNome", "Contabilidade Silva");
        window.put("responderPara", "contato@silva.com.br");
        assertThat(s.office().api().put("/api/escritorio", window).status()).isEqualTo(200);

        // nova solicitacao: o passo "+2 dias" sai as 10h (inicio da janela, nao as 9h)
        ApiClient.Response request = s.office().api().post("/api/solicitacoes", Map.of("clienteId", s.clientId(),
                "modeloId", s.templateId(), "prazo", "2026-10-26"));
        assertThat(request.status()).as(request.raw()).isEqualTo(201);
        Instant second = query("select programado_para from lembrete where solicitacao_id = ? and ordem = 2", rs -> {
            rs.next();
            return rs.getTimestamp(1).toInstant();
        }, UUID.fromString(request.body().path("solicitacao").path("id").asString("")));
        assertThat(second).isEqualTo(Instant.parse("2026-10-21T13:00:00Z"));

        // o primeiro lembrete (agora, 12h) sai com o remetente configurado; depois das 18h nada sai
        run(s);
        String clientEmail = query("select email from contato where cliente_id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, UUID.fromString(s.clientId()));
        List<EmailMessage> mails = mailTo(clientEmail);
        assertThat(mails).isNotEmpty();
        assertThat(mails.get(0).fromName()).isEqualTo("Contabilidade Silva");
        assertThat(mails.get(0).replyTo()).isEqualTo("contato@silva.com.br");
        int sentBefore = mails.size();
        at("2026-10-21T21:30:00Z"); // 18h30 em Sao Paulo: fora da janela de 10h-18h
        run(s);
        assertThat(mailTo(clientEmail)).hasSize(sentBefore);
    }

    private static byte[] png() throws IOException {
        BufferedImage image = new BufferedImage(40, 30, BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < 40; x++) {
            for (int y = 0; y < 30; y++) {
                image.setRGB(x, y, (x * 6) << 16 | (y * 8) << 8 | 0x80);
            }
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    private ApiClient.Response uploadLogo(Office office, String name, byte[] content) {
        return office.api().postMultipart("/api/escritorio/logo", Map.of(), "arquivo", name, content);
    }

    @Test
    void theLogoIsValidatedStoredAndShownToTheClientAndInTheProtocol() throws IOException {
        Scenario s = scenario("Cliente logo");
        assertThat(uploadLogo(s.office(), "logo.gif", png()).status()).as("so PNG ou JPG").isEqualTo(400);
        assertThat(uploadLogo(s.office(), "logo.png", "isto nao e imagem".getBytes(StandardCharsets.UTF_8)).status())
                .as("o conteudo e conferido pelos bytes").isEqualTo(400);
        assertThat(uploadLogo(s.office(), "logo.png", new byte[600 * 1024]).status()).as("ate 512 KB").isEqualTo(400);
        assertThat(s.office().api().get("/api/escritorio/logo").status()).isEqualTo(404);

        ApiClient.Response ok = uploadLogo(s.office(), "logo.png", png());
        assertThat(ok.status()).as(ok.raw()).isEqualTo(200);
        assertThat(ok.body().path("temLogo").asBoolean(false)).isTrue();
        HttpResponse<byte[]> own = s.office().api().getBytes("/api/escritorio/logo");
        assertThat(own.statusCode()).isEqualTo(200);
        assertThat(own.headers().firstValue("Content-Type")).hasValue("image/png");
        assertThat(own.headers().firstValue("X-Content-Type-Options")).hasValue("nosniff");
        assertThat(ImageIO.read(new ByteArrayInputStream(own.body()))).isNotNull();

        // a pagina do cliente sabe que ha logo e o busca com o token do link
        ApiClient.Response publicView = new ApiClient(port).get("/api/public/r/" + s.token());
        assertThat(publicView.body().path("escritorioTemLogo").asBoolean(false)).isTrue();
        HttpResponse<byte[]> publicLogo = new ApiClient(port).getBytes("/api/public/r/" + s.token() + "/logo");
        assertThat(publicLogo.statusCode()).isEqualTo(200);
        assertThat(publicLogo.headers().firstValue("Content-Type")).hasValue("image/png");
        assertThat(publicLogo.headers().firstValue("X-Content-Type-Options")).hasValue("nosniff");
        assertThat(new ApiClient(port).getBytes("/api/public/r/token-que-nao-existe/logo").statusCode()).isEqualTo(404);

        // o logo entra no protocolo sem quebrar nada
        assertThat(s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/protocolo.pdf").statusCode()).isEqualTo(200);

        String key = query("select logo_chave from escritorio where id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, s.officeId());
        assertThat(storage.stat(key)).isPresent();
        ApiClient.Response removed = s.office().api().delete("/api/escritorio/logo");
        assertThat(removed.status()).isEqualTo(200);
        assertThat(removed.body().path("temLogo").asBoolean(true)).isFalse();
        assertThat(storage.stat(key)).isEmpty();
        assertThat(new ApiClient(port).getBytes("/api/public/r/" + s.token() + "/logo").statusCode()).isEqualTo(404);
    }

    // ================================================================================= cancelamento

    @Test
    void cancellingKeepsExportingAllowedButStopsNewWorkAndCanBeUndone() {
        Scenario s = scenario("Cliente cancelamento");
        // lembretes automaticos ligados para provar que param
        ApiClient.Response withReminders = s.office().api().post("/api/solicitacoes", Map.of("clienteId", s.clientId(),
                "modeloId", s.templateId(), "prazo", "2026-10-26"));
        assertThat(withReminders.status()).isEqualTo(201);

        assertThat(s.office().api().post("/api/escritorio/cancelamento", Map.of("senha", "senha-errada")).status())
                .as("exige a senha de quem pede").isIn(400, 401, 403);
        assertThat(s.office().api().get("/api/escritorio").body().path("canceladoEm").isNull()).isTrue();

        ApiClient.Response cancelled = s.office().api().post("/api/escritorio/cancelamento", Map.of("senha", TestOffices.PASSWORD));
        assertThat(cancelled.status()).as(cancelled.raw()).isEqualTo(200);
        assertThat(cancelled.body().path("exclusaoEm").asString("")).startsWith("2026-11-18T15:00");
        run(s);
        List<EmailMessage> notice = mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Cancelamento do escritório")).toList();
        assertThat(notice).hasSize(1);
        assertThat(notice.get(0).subject()).contains("18/11/2026");

        ApiClient.Response blocked = s.office().api().post("/api/solicitacoes", Map.of("clienteId", s.clientId(), "modeloId", s.templateId()));
        assertThat(blocked.status()).isEqualTo(409);
        assertThat(blocked.text("code")).isEqualTo("ESCRITORIO_CANCELADO");
        assertThat(s.office().api().getBytes("/api/solicitacoes/" + s.requestId() + "/protocolo.pdf").statusCode()).as("exportar continua").isEqualTo(200);
        String clientEmail = query("select email from contato where cliente_id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, UUID.fromString(s.clientId()));
        assertThat(mailTo(clientEmail)).as("nenhum lembrete sai para um escritorio cancelado").isEmpty();

        // a 7 dias do fim: ultimo aviso, uma vez so
        at("2026-11-12T15:00:00Z");
        run(s);
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Faltam 7 dias"))).hasSize(1);

        // reativar volta ao normal
        at("2026-10-19T15:30:00Z");
        login(s.office());
        ApiClient.Response back = s.office().api().post("/api/escritorio/reativacao", Map.of());
        assertThat(back.status()).isEqualTo(200);
        assertThat(back.body().path("canceladoEm").isNull()).isTrue();
        assertThat(s.office().api().post("/api/solicitacoes", Map.of("clienteId", s.clientId(), "modeloId", s.templateId())).status())
                .isEqualTo(201);
    }

    @Test
    void afterThirtyDaysACancelledOfficeIsDeletedForGoodIncludingTheAuditTrailAndFiles() {
        Scenario s = scenario("Cliente exclusão total");
        fillRequired(s);
        assertThat(uploadLogoQuietly(s.office())).isEqualTo(200);
        List<String> keys = new ArrayList<>(storageKeys(s));
        keys.add(query("select logo_chave from escritorio where id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, s.officeId()));
        assertThat(keys).hasSize(3).allSatisfy(k -> assertThat(storage.stat(k)).isPresent());
        assertThat(count("select count(*) from evento where escritorio_id = ?", s.officeId())).isPositive();
        assertThat(s.office().api().post("/api/escritorio/cancelamento", Map.of("senha", TestOffices.PASSWORD)).status()).isEqualTo(200);

        // antes dos 30 dias: nada e apagado
        at("2026-11-17T15:00:00Z");
        engine.runOnce();
        assertThat(count("select count(*) from escritorio where id = ?", s.officeId())).isEqualTo(1);
        assertThat(keys).allSatisfy(k -> assertThat(storage.stat(k)).isPresent());

        // depois: tudo some, do banco (inclusive a trilha) e do armazenamento
        at("2026-11-18T16:00:00Z");
        engine.runOnce();
        assertThat(count("select count(*) from escritorio where id = ?", s.officeId())).isZero();
        assertThat(keys).allSatisfy(k -> assertThat(storage.stat(k)).isEmpty());
        List<String> tables = query("""
                select table_name from information_schema.columns
                where table_schema = 'public' and column_name = 'escritorio_id' order by 1""", rs -> {
            List<String> names = new ArrayList<>();
            while (rs.next()) {
                names.add(rs.getString(1));
            }
            return names;
        });
        assertThat(tables).contains("evento", "arquivo", "usuario", "solicitacao");
        for (String table : tables) {
            assertThat(count("select count(*) from " + table + " where escritorio_id = ?", s.officeId()))
                    .as("sobrou linha em " + table).isZero();
        }
        assertThat(new ApiClient(port).post("/api/auth/login", Map.of("email", s.office().email(), "senha", TestOffices.PASSWORD))
                .status()).as("a conta deixou de existir").isEqualTo(401);
        assertThat(new ApiClient(port).get("/api/public/r/" + s.token()).status()).as("o link do cliente deixou de abrir").isIn(404, 410);
    }

    private int uploadLogoQuietly(Office office) {
        try {
            return uploadLogo(office, "logo.png", png()).status();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void theApplicationRoleCannotCallTheDeletionFunctionNorDeleteEvents() throws SQLException {
        Scenario s = scenario("Cliente permissão");
        try (Connection db = connectAs("temandei_app", APP_PASSWORD); PreparedStatement ps = db.prepareStatement("select excluir_escritorio_definitivo(?)")) {
            ps.setObject(1, s.officeId());
            org.assertj.core.api.Assertions.assertThatThrownBy(ps::execute).hasMessageContaining("permission denied");
        }
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement("delete from evento where escritorio_id = ?")) {
            ps.setObject(1, s.officeId());
            org.assertj.core.api.Assertions.assertThatThrownBy(ps::execute).hasMessageContaining("permission denied");
        }
        assertThat(count("select count(*) from escritorio where id = ?", s.officeId())).isEqualTo(1);
    }

    @Test
    void sanitizedNamesNeverEscapeTheFolderNorUseReservedNames() {
        assertThat(ExportNames.clean("../../etc/passwd", 80)).doesNotContain("/").doesNotContain("..");
        assertThat(ExportNames.clean("CON", 80)).isEqualTo("_CON");
        assertThat(ExportNames.clean("aux.txt", 80)).isEqualTo("_aux.txt");
        assertThat(ExportNames.clean("   ...  ", 80)).isEqualTo("sem nome");
        assertThat(ExportNames.clean("a".repeat(300), 80)).hasSize(80);
        assertThat(ExportNames.clean("Relatório \"final\"?*", 80)).isEqualTo("Relatório final");
        assertThat(ExportNames.extension("foto.JPG", "image/jpeg")).isEqualTo("jpg");
        assertThat(ExportNames.extension("sem-extensao", "application/pdf")).isEqualTo("pdf");
        assertThat(ExportNames.extension("estranho.<script>", "image/png")).isEqualTo("png");
        ExportNames names = new ExportNames();
        assertThat(names.unique("p", "01 Extrato", "pdf")).isEqualTo("01 Extrato.pdf");
        assertThat(names.unique("p", "01 Extrato", "pdf")).isEqualTo("01 Extrato (2).pdf");
        assertThat(names.unique("p", "01 EXTRATO", "pdf")).as("sem diferenciar maiusculas, como no Windows").isEqualTo("01 EXTRATO (3).pdf");
        assertThat(names.unique("outra", "01 Extrato", "pdf")).isEqualTo("01 Extrato.pdf");
    }
}
