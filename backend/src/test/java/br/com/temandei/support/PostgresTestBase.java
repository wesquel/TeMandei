package br.com.temandei.support;

import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Postgres 17 real em contêiner, criado com o MESMO script de papeis do docker-compose
 * (docker/postgres/init/01-roles.sh): temandei_owner, temandei_app (sem privilegio de dono) e temandei_system.
 * Um unico contêiner e compartilhado por todas as classes de teste.
 */
public abstract class PostgresTestBase {

    public static final String OWNER_PASSWORD = "owner_dev";
    public static final String APP_PASSWORD = "app_dev";
    public static final String SYSTEM_PASSWORD = "system_dev";
    /** Chave AES-256 so para testes (32 bytes em base64). */
    public static final String TEST_ENCRYPTION_KEY = "dGVzdC1rZXktb25seS1mb3ItdW5pdC10ZXN0cy0zMkI=";

    /** Segredo da assinatura dos webhooks do gateway de pagamento e token do painel do operador, so para testes. */
    public static final String TEST_WEBHOOK_SECRET = "segredo-de-teste-do-webhook-do-gateway";
    public static final String TEST_OPERATOR_TOKEN = "token-de-teste-do-operador-0123456789";

    /** Segredo que deriva o token dos links dos clientes, so para testes. */
    public static final String TEST_LINK_SECRET = "segredo-de-teste-dos-links-0123456789-abcdef";

    /** Segredo das URLs assinadas do armazenamento local, so para testes. */
    public static final String TEST_SIGNING_KEY = "chave-de-teste-das-urls-assinadas-0123456789";
    /** Pasta temporaria do armazenamento local, apagada no fim da execucao. */
    public static final java.nio.file.Path STORAGE_ROOT = createStorageRoot();

    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17")
            .withUsername("postgres")
            .withPassword("postgres_dev")
            .withDatabaseName("postgres")
            // cada contexto do Spring em cache segura as suas conexoes (um pool para a aplicacao e outro para o papel do sistema);
            // com dezenas de classes de teste o padrao de 100 acaba. O banco de teste e descartavel, 300 nao custa nada.
            .withCommand("postgres", "-c", "max_connections=300")
            .withEnv("TEMANDEI_OWNER_PASSWORD", OWNER_PASSWORD)
            .withEnv("TEMANDEI_APP_PASSWORD", APP_PASSWORD)
            .withEnv("TEMANDEI_SYSTEM_PASSWORD", SYSTEM_PASSWORD)
            .withCopyFileToContainer(
                    MountableFile.forHostPath(Path.of("..", "docker", "postgres", "init", "01-roles.sh").toAbsolutePath().normalize()),
                    "/docker-entrypoint-initdb.d/01-roles.sh");

    static {
        // Os testes fazem dezenas de logins do mesmo IP; o limite de requisicoes tem teste proprio, que o religa com
        // @SpringBootTest(properties) (propriedade de sistema tem menos precedencia que as do teste).
        System.setProperty("temandei.rate-limit.enabled", "false");
        // O agendador de lembretes fica desligado nos testes: eles chamam o motor direto, com relogio controlado.
        System.setProperty("temandei.scheduler.enabled", "false");
        // Os e-mails da conta (redefinir senha etc.) saem na propria thread nos testes, para ficarem deterministicos.
        System.setProperty("temandei.identity.async-mail", "false");
        System.setProperty("temandei.waitlist.async-mail", "false");
        // Cada contexto do Spring em cache tem o seu pool; com o padrao de producao (20) uns dez contextos esgotam o max_connections (100)
        // do Postgres de teste. Quem precisa de outro tamanho (RlsIntegrationTest usa 1) diz no proprio @SpringBootTest.
        System.setProperty("spring.datasource.hikari.maximum-pool-size", "5");
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", PostgresTestBase::jdbcUrl);
        registry.add("spring.datasource.username", () -> "temandei_app");
        registry.add("spring.datasource.password", () -> APP_PASSWORD);
        registry.add("spring.flyway.url", PostgresTestBase::jdbcUrl);
        registry.add("spring.flyway.user", () -> "temandei_owner");
        registry.add("spring.flyway.password", () -> OWNER_PASSWORD);
        registry.add("temandei.identity.totp-encryption-key", () -> TEST_ENCRYPTION_KEY);
        registry.add("temandei.storage.signing-key", () -> TEST_SIGNING_KEY);
        registry.add("temandei.requests.link-secret", () -> TEST_LINK_SECRET);
        registry.add("temandei.billing.webhook-secret", () -> TEST_WEBHOOK_SECRET);
        registry.add("temandei.billing.fake.enabled", () -> "true");
        registry.add("temandei.operator.token", () -> TEST_OPERATOR_TOKEN);
        // Papel do sistema (ignora o RLS): so os jobs usam, para descobrir quais escritorios tem trabalho.
        registry.add("temandei.system-db.url", PostgresTestBase::jdbcUrl);
        registry.add("temandei.system-db.username", () -> "temandei_system");
        registry.add("temandei.system-db.password", () -> SYSTEM_PASSWORD);
        registry.add("temandei.storage.local.root", () -> STORAGE_ROOT.toString());
    }

    private static java.nio.file.Path createStorageRoot() {
        try {
            java.nio.file.Path dir = java.nio.file.Files.createTempDirectory("temandei-storage-");
            Runtime.getRuntime().addShutdownHook(new Thread(() -> deleteRecursively(dir)));
            return dir;
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void deleteRecursively(java.nio.file.Path dir) {
        try (var walk = java.nio.file.Files.walk(dir)) {
            walk.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        } catch (java.io.IOException ignored) {
            // melhor esforco: e uma pasta temporaria
        }
    }

    public static String jdbcUrl() {
        return "jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getMappedPort(5432) + "/temandei";
    }

    /** Conexao direta, fora da aplicacao, com o papel indicado (para provar o que cada papel enxerga). */
    public static Connection connectAs(String role, String password) throws SQLException {
        return DriverManager.getConnection(jdbcUrl(), role, password);
    }
}
