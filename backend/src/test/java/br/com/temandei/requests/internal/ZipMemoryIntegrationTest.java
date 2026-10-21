package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.lang.management.ManagementFactory;
import java.lang.management.MemoryPoolMXBean;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import br.com.temandei.files.FileStorage;
import br.com.temandei.files.StorageKeys;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/**
 * Semana 6, tarefa 6.8: um ZIP de 300 MB sai em streaming sem estourar a memoria da JVM. Sao 30 arquivos de 10 MB. Se o ZIP (ou
 * um arquivo inteiro) fosse montado na memoria, o G1 o guardaria como objeto "humongous" na geracao antiga e o pico dela subiria
 * centenas de MB; com o streaming (buffer de 64 KB) o pico fica longe disso.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ZipMemoryIntegrationTest extends PostgresTestBase {

    private static final int FILES = 30;
    private static final int FILE_BYTES = 10 * 1024 * 1024;
    private static final long LIMIT_BYTES = 120L * 1024 * 1024;

    @LocalServerPort
    int port;

    @Autowired
    FileStorage storage;

    @Test
    void aThreeHundredMegabyteZipIsStreamedWithoutLoadingItIntoMemory() throws Exception {
        Office office = TestOffices.newOffice(port);
        ApiClient.Response template = office.api().post("/api/modelos", Map.of("nome", "Fechamento " + UUID.randomUUID(),
                "categoria", "OUTRO", "prazoPadraoDias", 7, "itens", List.of(Map.of("titulo", "Extratos", "instrucao", "Todos",
                        "tipo", "ARQUIVO", "obrigatorio", true))));
        ApiClient.Response client = office.api().post("/api/clientes", Map.of("nome", "Cliente grande", "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Contato", "email", "grande-" + UUID.randomUUID() + "@teste.com"))));
        ApiClient.Response request = office.api().post("/api/solicitacoes", Map.of("clienteId", client.text("id"),
                "modeloId", template.text("id"), "lembretesAutomaticos", false));
        String requestId = request.body().path("solicitacao").path("id").asString("");
        UUID itemId = UUID.fromString(request.body().path("solicitacao").path("itens").get(0).path("id").asString(""));
        UUID officeId = query("select id from escritorio where nome = ?", office.officeName());

        // 30 arquivos de 10 MB gravados direto no armazenamento (o upload de verdade tem limite de 25 MB por arquivo)
        byte[] block = new byte[FILE_BYTES];
        Random random = new Random(42);
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD);
             PreparedStatement insert = db.prepareStatement("""
                     insert into arquivo (id, escritorio_id, solicitacao_id, item_id, chave, nome_original, tipo, tamanho, sha256,
                                          status, concluido_em)
                     values (?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, 'CONCLUIDO', now())""")) {
            for (int i = 0; i < FILES; i++) {
                random.nextBytes(block);
                String key = StorageKeys.newKey();
                storage.put(key, block);
                insert.setObject(1, UUID.randomUUID());
                insert.setObject(2, officeId);
                insert.setObject(3, UUID.fromString(requestId));
                insert.setObject(4, itemId);
                insert.setString(5, key);
                insert.setString(6, "extrato " + i + ".pdf");
                insert.setLong(7, FILE_BYTES);
                insert.setString(8, String.format("%064x", i));
                insert.executeUpdate();
            }
        }
        block = null;

        List<MemoryPoolMXBean> oldPools = ManagementFactory.getMemoryPoolMXBeans().stream()
                .filter(p -> p.getName().contains("Old Gen") || p.getName().contains("Tenured")).toList();
        assertThat(oldPools).as("pool da geracao antiga da JVM").isNotEmpty();
        System.gc();
        long baseline = oldPools.stream().mapToLong(p -> p.getUsage().getUsed()).sum();
        oldPools.forEach(MemoryPoolMXBean::resetPeakUsage);

        long total = 0;
        int entries = 0;
        HttpResponse<InputStream> response = office.api().getStream("/api/solicitacoes/" + requestId + "/zip");
        assertThat(response.statusCode()).isEqualTo(200);
        byte[] sink = new byte[64 * 1024];
        try (ZipInputStream zip = new ZipInputStream(response.body())) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                entries++;
                int read;
                while ((read = zip.read(sink)) != -1) {
                    total += read;
                }
            }
        }
        long peak = oldPools.stream().mapToLong(p -> p.getPeakUsage().getUsed()).sum();

        assertThat(entries).isEqualTo(FILES);
        assertThat(total).isEqualTo((long) FILES * FILE_BYTES);
        assertThat(peak - baseline).as("pico da geracao antiga durante o ZIP de 300 MB (bytes acima do que ja havia)")
                .isLessThan(LIMIT_BYTES);
    }

    private UUID query(String sql, String arg) throws Exception {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(sql)) {
            ps.setString(1, arg);
            try (var rs = ps.executeQuery()) {
                rs.next();
                return rs.getObject(1, UUID.class);
            }
        }
    }
}
