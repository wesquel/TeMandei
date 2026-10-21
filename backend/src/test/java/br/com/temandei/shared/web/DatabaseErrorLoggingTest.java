package br.com.temandei.shared.web;

import static org.assertj.core.api.Assertions.assertThat;

import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Semana 9: um erro de banco sem tratamento vira 500 generico e o log nao guarda os valores de linha que o Postgres poe na mensagem. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(DatabaseErrorLoggingTest.Boom.class)
@ExtendWith(OutputCaptureExtension.class)
class DatabaseErrorLoggingTest extends PostgresTestBase {

    static final String SECRET = "segredo-de-um-cliente@exemplo.com";

    @TestConfiguration
    @RestController
    static class Boom {
        @GetMapping("/api/teste/erro-de-banco")
        String boom() {
            throw new DuplicateKeyException("ERROR: duplicate key value violates unique constraint \"cliente_email_key\"\n  Detail: Key (email)=("
                    + SECRET + ") already exists.", new java.sql.SQLException("Detail: Key (email)=(" + SECRET + ")", "23505"));
        }
    }

    @LocalServerPort
    int port;

    @Test
    void anUnhandledDatabaseErrorAnswersAGenericFiveHundredAndLogsNoRowValues(CapturedOutput output) {
        Office office = TestOffices.newOffice(port);

        var response = office.api().get("/api/teste/erro-de-banco");

        assertThat(response.status()).isEqualTo(500);
        assertThat(response.text("code")).isEqualTo("ERRO_INTERNO");
        assertThat(response.raw()).doesNotContain(SECRET).doesNotContain("cliente_email_key");
        assertThat(output.getAll()).contains("DuplicateKeyException").contains("23505").doesNotContain(SECRET).doesNotContain("cliente_email_key");
    }
}
