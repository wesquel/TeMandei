package br.com.temandei.clients.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.stream.IntStream;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ClientImportIntegrationTest extends PostgresTestBase {

    private static final String MAPPING = "{\"nome\":0,\"contatoNome\":1,\"email\":2,\"telefone\":3,\"etiquetas\":4}";

    @LocalServerPort
    int port;

    private Office office() {
        return TestOffices.newOffice(port);
    }

    private static byte[] windows1252(String text) {
        return text.getBytes(Charset.forName("windows-1252"));
    }

    private ApiClient.Response preview(Office o, byte[] csv) {
        return o.api().postMultipart("/api/clientes/importacao/previa", Map.of(), "arquivo", "clientes.csv", csv);
    }

    private ApiClient.Response run(Office o, byte[] csv, String mapping, boolean dryRun) {
        return o.api().postMultipart("/api/clientes/importacao",
                Map.of("mapeamento", mapping, "validarApenas", String.valueOf(dryRun)), "arquivo", "clientes.csv", csv);
    }

    private static final String SAMPLE = """
            Razão Social;Responsável;E-mail;Celular;Grupo
            Padaria Pão Nosso;Sr. João;joao@padaria.com;(11) 91234-5678;Simples|Varejo
            Clínica Sorriso;Dra. Lúcia;lucia@sorriso.com;;Saúde
            Mercado Beta;;;(21) 98888-7777;Simples
            """;

    @Test
    void previewDetectsEncodingDelimiterAndSuggestsTheColumnMapping() {
        Office o = office();

        ApiClient.Response preview = preview(o, windows1252(SAMPLE));

        assertThat(preview.status()).as(preview.raw()).isEqualTo(200);
        assertThat(preview.text("delimitador")).isEqualTo(";");
        assertThat(preview.body().path("totalLinhas").asInt()).isEqualTo(3);
        assertThat(preview.body().path("cabecalhos").get(0).asString("")).isEqualTo("Razão Social");
        var suggestion = preview.body().path("mapeamentoSugerido");
        assertThat(suggestion.path("nome").asInt()).isZero();
        assertThat(suggestion.path("contatoNome").asInt()).isEqualTo(1);
        assertThat(suggestion.path("email").asInt()).isEqualTo(2);
        assertThat(suggestion.path("telefone").asInt()).isEqualTo(3);
        assertThat(suggestion.path("etiquetas").asInt()).isEqualTo(4);
        assertThat(preview.body().path("amostra").get(0).get(0).asString("")).isEqualTo("Padaria Pão Nosso");
    }

    @Test
    void importCreatesClientsContactsAndTagsAndIsSafeToRepeat() {
        Office o = office();

        ApiClient.Response first = run(o, windows1252(SAMPLE), MAPPING, false);
        assertThat(first.status()).as(first.raw()).isEqualTo(200);
        assertThat(first.body().path("criados").asInt()).isEqualTo(3);
        assertThat(first.body().path("comErro").asInt()).isZero();

        ApiClient.Response list = o.api().get("/api/clientes");
        assertThat(list.body().path("total").asLong()).isEqualTo(3);
        ApiClient.Response padaria = o.api().get("/api/clientes?busca=Padaria");
        String id = padaria.body().path("itens").get(0).path("id").asString("");
        ApiClient.Response detail = o.api().get("/api/clientes/" + id);
        assertThat(detail.body().path("etiquetas").valueStream().map(n -> n.asString("")).toList())
                .containsExactly("Simples", "Varejo");
        assertThat(detail.body().path("contatos").get(0).path("telefone").asString("")).isEqualTo("+5511912345678");
        assertThat(detail.body().path("contatos").get(0).path("nome").asString("")).isEqualTo("Sr. João");

        // Importar o mesmo arquivo de novo nao muda nada.
        ApiClient.Response second = run(o, windows1252(SAMPLE), MAPPING, false);
        assertThat(second.body().path("criados").asInt()).isZero();
        assertThat(second.body().path("atualizados").asInt()).isZero();
        assertThat(second.body().path("iguais").asInt()).isEqualTo(3);
        assertThat(o.api().get("/api/clientes").body().path("total").asLong()).isEqualTo(3);
        assertThat(o.api().get("/api/clientes/" + id).body().path("contatos").size()).isEqualTo(1);
    }

    @Test
    void dryRunReportsWithoutWritingAnything() {
        Office o = office();

        ApiClient.Response simulated = run(o, windows1252(SAMPLE), MAPPING, true);

        assertThat(simulated.body().path("simulacao").asBoolean()).isTrue();
        assertThat(simulated.body().path("criados").asInt()).isEqualTo(3);
        assertThat(o.api().get("/api/clientes").body().path("total").asLong()).isZero();
        // E depois da simulacao, a importacao de verdade ainda cria tudo.
        assertThat(run(o, windows1252(SAMPLE), MAPPING, false).body().path("criados").asInt()).isEqualTo(3);
    }

    @Test
    void rowsWithErrorsAreReportedByLineAndTheValidOnesAreStillImported() {
        Office o = office();
        String csv = """
                Nome,Contato,Email,Telefone,Tags
                Cliente Bom,Ana,ana@bom.com,,ok
                ,Sem nome,x@x.com,,
                Email Ruim,Bia,isso-nao-e-email,,
                Telefone Ruim,Caio,,123,
                Outro Bom,,,(31) 97777-6666,
                """;

        ApiClient.Response report = run(o, csv.getBytes(StandardCharsets.UTF_8), MAPPING, false);

        assertThat(report.body().path("criados").asInt()).isEqualTo(2);
        assertThat(report.body().path("comErro").asInt()).isEqualTo(3);
        var errors = report.body().path("erros");
        assertThat(errors.get(0).path("linha").asInt()).as("a linha 1 e o cabecalho").isEqualTo(3);
        assertThat(errors.get(0).path("mensagem").asString("")).contains("nome do cliente");
        assertThat(errors.get(1).path("linha").asInt()).isEqualTo(4);
        assertThat(errors.get(1).path("mensagem").asString("")).contains("E-mail inválido");
        assertThat(errors.get(2).path("linha").asInt()).isEqualTo(5);
        assertThat(errors.get(2).path("mensagem").asString("")).contains("Telefone inválido");
        assertThat(o.api().get("/api/clientes").body().path("total").asLong()).isEqualTo(2);
    }

    @Test
    void reimportingCompletesExistingClientsWithoutErasingWhatTheyHave() {
        Office o = office();
        run(o, "Nome,Contato,Email,Telefone,Tags\nOmega,Ana,ana@omega.com,,simples\n".getBytes(StandardCharsets.UTF_8), MAPPING, false);

        ApiClient.Response again = run(o,
                "Nome,Contato,Email,Telefone,Tags\nOmega,,ana@omega.com,(11) 95555-4444,varejo\nOmega,Beto,beto@omega.com,,\n"
                        .getBytes(StandardCharsets.UTF_8), MAPPING, false);

        assertThat(again.body().path("criados").asInt()).isZero();
        assertThat(again.body().path("atualizados").asInt()).isEqualTo(2);
        String id = o.api().get("/api/clientes?busca=Omega").body().path("itens").get(0).path("id").asString("");
        var detail = o.api().get("/api/clientes/" + id).body();
        assertThat(detail.path("etiquetas").valueStream().map(n -> n.asString("")).toList()).containsExactly("simples", "varejo");
        assertThat(detail.path("contatos").size()).isEqualTo(2);
        var ana = detail.path("contatos").get(0);
        assertThat(ana.path("nome").asString("")).as("o nome ja existente e mantido").isEqualTo("Ana");
        assertThat(ana.path("email").asString("")).isEqualTo("ana@omega.com");
        assertThat(ana.path("telefone").asString("")).isEqualTo("+5511955554444");
        assertThat(ana.path("principal").asBoolean()).isTrue();
    }

    @Test
    void importsOneHundredClientsInOneGo() {
        Office o = office();
        StringBuilder csv = new StringBuilder("Nome;Contato;Email;Telefone;Tags\n");
        IntStream.rangeClosed(1, 100).forEach(i -> csv.append("Cliente ").append(i).append(";Contato ").append(i)
                .append(";c").append(i).append("@cliente.com;(11) 9").append(String.format("%04d", i)).append("-0000;simples\n"));

        long start = System.nanoTime();
        ApiClient.Response report = run(o, csv.toString().getBytes(StandardCharsets.UTF_8), MAPPING, false);
        long millis = (System.nanoTime() - start) / 1_000_000;

        assertThat(report.body().path("criados").asInt()).isEqualTo(100);
        assertThat(o.api().get("/api/clientes?tamanho=200").body().path("total").asLong()).isEqualTo(100);
        assertThat(millis).as("100 clientes em menos de 10 s").isLessThan(10_000);
    }

    @Test
    void refusesFilesThatAreNotCsvAndBadMappings() {
        Office o = office();

        byte[] xlsxLike = new byte[] {'P', 'K', 3, 4, 0, 0, 0, 0};
        ApiClient.Response xlsx = run(o, xlsxLike, MAPPING, false);
        assertThat(xlsx.status()).isEqualTo(400);
        assertThat(xlsx.text("code")).isEqualTo("PLANILHA_INVALIDA");
        assertThat(xlsx.text("detail")).contains("CSV");

        assertThat(run(o, new byte[0], MAPPING, false).text("code")).isEqualTo("PLANILHA_VAZIA");
        assertThat(run(o, "Nome\n".getBytes(StandardCharsets.UTF_8), "{\"nome\":0}", false).text("code")).isEqualTo("PLANILHA_VAZIA");

        byte[] valid = "Nome,Email\nX,x@x.com\n".getBytes(StandardCharsets.UTF_8);
        assertThat(run(o, valid, "{\"email\":1}", false).text("code")).isEqualTo("MAPEAMENTO_INVALIDO");
        assertThat(run(o, valid, "{\"nome\":9}", false).text("code")).isEqualTo("MAPEAMENTO_INVALIDO");
        assertThat(run(o, valid, "{\"nome\":0,\"cpf\":1}", false).text("code")).isEqualTo("MAPEAMENTO_INVALIDO");
        assertThat(run(o, valid, "isso nao e json", false).text("code")).isEqualTo("MAPEAMENTO_INVALIDO");
    }

    @Test
    void importedClientsBelongOnlyToTheImportingOffice() {
        Office a = office();
        Office b = office();
        run(a, windows1252(SAMPLE), MAPPING, false);

        assertThat(b.api().get("/api/clientes").body().path("total").asLong()).isZero();
        // O mesmo arquivo importado em B cria tudo de novo, sem tocar nos clientes de A.
        assertThat(run(b, windows1252(SAMPLE), MAPPING, false).body().path("criados").asInt()).isEqualTo(3);
        assertThat(a.api().get("/api/clientes").body().path("total").asLong()).isEqualTo(3);
    }
}
