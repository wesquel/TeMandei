package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

/**
 * Carga do job de lembretes (semana 8): centenas de lembretes vencendo no mesmo minuto, processados enquanto o escritorio usa o
 * painel. Prova que o job termina em tempo razoavel, envia cada lembrete uma unica vez e nao segura o resto da aplicacao.
 * O tamanho vem de {@code -Dtemandei.load.reminders=N} (padrao 120, para o {@code make check} continuar rapido; o roteiro de
 * carga usa mais).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import({RecordingEmailConfig.class, ReminderLoadTest.TestClock.class})
class ReminderLoadTest extends PostgresTestBase {

    private static final Instant MONDAY_NOON = Instant.parse("2026-10-19T15:00:00Z"); // 12h em Sao Paulo

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock loadClock() {
            return new MutableClock(MONDAY_NOON);
        }
    }

    @LocalServerPort
    int port;
    @Autowired
    MutableClock clock;
    @Autowired
    NotificationEngine engine;

    @Test
    void manyDueRemindersAreSentOnceEachWithoutStallingTheOfficeUsingThePanel() throws Exception {
        int total = Integer.getInteger("temandei.load.reminders", 120);
        clock.set(MONDAY_NOON);
        Office office = TestOffices.newOffice(port);
        // o plano Essencial so aceita 50 clientes; o teste precisa de mais
        assertThat(office.api().post("/api/assinatura/plano", Map.of("plano", "ESCRITORIO")).status()).isEqualTo(200);
        ApiClient.Response template = office.api().post("/api/modelos", Map.of("nome", "Carga " + UUID.randomUUID(), "categoria", "OUTRO",
                "prazoPadraoDias", 7, "itens", List.of(Map.of("titulo", "Regime", "instrucao", "Qual o regime", "tipo", "TEXTO",
                        "obrigatorio", true))));
        assertThat(template.status()).as(template.raw()).isEqualTo(201);
        List<String> addresses = new ArrayList<>();
        for (int i = 0; i < total; i++) {
            String email = "carga-" + i + "-" + UUID.randomUUID() + "@cliente.com";
            ApiClient.Response client = office.api().post("/api/clientes", Map.of("nome", "Cliente " + i, "etiquetas", List.of(),
                    "contatos", List.of(Map.of("nome", "Contato " + i, "email", email))));
            assertThat(client.status()).as(client.raw()).isEqualTo(201);
            ApiClient.Response request = office.api().post("/api/solicitacoes", Map.of("clienteId", client.text("id"),
                    "modeloId", template.text("id"), "prazo", "2026-10-26"));
            assertThat(request.status()).as(request.raw()).isEqualTo(201);
            addresses.add(email);
        }
        UUID officeId = officeId(office.officeName());
        long dueNow = scalar("select count(*) from lembrete where escritorio_id = ? and status = 'PENDENTE' and ordem = 1",
                officeId);
        // o primeiro passo da sequencia vence no ato da criacao (hoje, 12h)
        clock.set(MONDAY_NOON.plus(Duration.ofMinutes(1)));
        int sentBefore = RecordingEmailConfig.SENT.size();

        // o escritorio olha o painel durante o job
        List<Long> panelMillis = Collections.synchronizedList(new ArrayList<>());
        AtomicBoolean running = new AtomicBoolean(true);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        List<Future<?>> watchers = new ArrayList<>();
        for (int w = 0; w < 2; w++) {
            watchers.add(pool.submit(() -> {
                while (running.get()) {
                    long t0 = System.nanoTime();
                    ApiClient.Response response = office.api().get("/api/painel/hoje");
                    panelMillis.add((System.nanoTime() - t0) / 1_000_000);
                    assertThat(response.status()).isEqualTo(200);
                }
                return null;
            }));
        }

        long started = System.nanoTime();
        engine.processOffice(officeId);
        long jobMillis = (System.nanoTime() - started) / 1_000_000;
        running.set(false);
        for (Future<?> watcher : watchers) {
            watcher.get(30, TimeUnit.SECONDS);
        }
        pool.shutdown();

        long sent = scalar("select count(*) from lembrete where escritorio_id = ? and status = 'ENVIADO'", officeId);
        List<br.com.temandei.notifications.EmailSender.EmailMessage> reminders = RecordingEmailConfig.SENT.stream().skip(sentBefore)
                .filter(m -> !m.textBody().contains("Dicas de início")).toList(); // a boas-vindas do onboarding nao e lembrete
        long delivered = reminders.size();
        System.out.printf("[carga] %d lembretes vencendo, %d enviados em %d ms (%.1f ms cada); painel durante o job: %d consultas, p95 %d ms, maximo %d ms%n",
                dueNow, sent, jobMillis, jobMillis / (double) Math.max(1, sent), panelMillis.size(), percentile(panelMillis, 95),
                panelMillis.stream().mapToLong(Long::longValue).max().orElse(0));

        assertThat(dueNow).as("lembretes que vencem agora").isEqualTo(total);
        assertThat(sent).as("lembretes marcados como enviados").isEqualTo(total);
        assertThat(delivered).as("e-mails entregues ao provedor: um por lembrete, nenhum repetido").isEqualTo(total);
        assertThat(reminders.stream().map(m -> m.to().toLowerCase()).distinct().count())
                .as("destinatarios distintos").isEqualTo(total);
        assertThat(jobMillis).as("o job inteiro").isLessThan(Duration.ofSeconds(60).toMillis());
        assertThat(panelMillis).as("o painel respondeu durante o job").isNotEmpty();
        assertThat(percentile(panelMillis, 95)).as("p95 do painel durante o job (ms)").isLessThan(2000);

        // rodar de novo logo em seguida nao reenvia nada
        engine.processOffice(officeId);
        assertThat(RecordingEmailConfig.SENT.stream().skip(sentBefore).filter(m -> !m.textBody().contains("Dicas de início")).count())
                .as("segunda rodada").isEqualTo(total);
        assertThat(addresses).hasSize(total);
    }

    private static long percentile(List<Long> values, int p) {
        List<Long> sorted = new ArrayList<>(values);
        Collections.sort(sorted);
        return sorted.isEmpty() ? 0 : sorted.get(Math.min(sorted.size() - 1, (int) Math.ceil(sorted.size() * p / 100.0) - 1));
    }

    private UUID officeId(String name) {
        return queryOne("select id from escritorio where nome = ?", name, UUID.class);
    }

    private long scalar(String sql, UUID officeId) {
        return queryOne(sql, officeId, Long.class);
    }

    // papel do sistema (ignora o RLS), como nos outros testes de job
    private <T> T queryOne(String sql, Object arg, Class<T> type) {
        try (Connection c = connectAs("temandei_system", SYSTEM_PASSWORD);
             java.sql.PreparedStatement s = c.prepareStatement(sql)) {
            s.setObject(1, arg);
            try (ResultSet rs = s.executeQuery()) {
                rs.next();
                return rs.getObject(1, type);
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }
}
