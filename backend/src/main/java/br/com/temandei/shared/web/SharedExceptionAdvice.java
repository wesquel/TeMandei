package br.com.temandei.shared.web;

import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

/** Converte erros em ProblemDetail com {@code code} e {@code detail} em portugues para toda a API. */
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
class SharedExceptionAdvice {

    private static final Logger LOG = LoggerFactory.getLogger(SharedExceptionAdvice.class);

    /**
     * Erro de banco que ninguem tratou: responde 500 e registra SO a classe do erro e o SQLState. A mensagem do Postgres traz
     * valores de linha ("Detail: Key (email)=(fulano@x.com) already exists"), e um rastro completo os levaria para o log.
     */
    @ExceptionHandler({DataAccessException.class, SQLException.class})
    ResponseEntity<ProblemDetail> handleDatabase(Exception e) {
        Throwable root = e;
        String sqlState = null;
        for (Throwable t = e; t != null; t = t.getCause()) {
            root = t;
            if (t instanceof SQLException sql && sql.getSQLState() != null) {
                sqlState = sql.getSQLState();
            }
        }
        LOG.error("Erro de banco de dados nao tratado: {} (causa: {}, SQLState {}). A mensagem do banco fica fora do log porque traz valores de linha.",
                e.getClass().getSimpleName(), root.getClass().getSimpleName(), sqlState);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(
                problem(HttpStatus.INTERNAL_SERVER_ERROR, "ERRO_INTERNO", "Algo deu errado do nosso lado. Tente de novo em instantes."));
    }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<ProblemDetail> handleApi(ApiException e) {
        ResponseEntity.BodyBuilder response = ResponseEntity.status(e.status());
        e.headers().forEach(response::header);
        return response.body(problem(e.status(), e.code(), e.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ProblemDetail> handleValidation(MethodArgumentNotValidException e) {
        Map<String, String> fields = new LinkedHashMap<>();
        e.getBindingResult().getFieldErrors()
                .forEach(error -> fields.putIfAbsent(error.getField(), error.getDefaultMessage()));
        ProblemDetail problem = problem(HttpStatus.BAD_REQUEST, "DADOS_INVALIDOS",
                fields.values().stream().findFirst().orElse("Dados inválidos."));
        problem.setProperty("campos", fields);
        return ResponseEntity.badRequest().body(problem);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ProblemDetail> handleUnreadable(HttpMessageNotReadableException e) {
        return ResponseEntity.badRequest().body(
                problem(HttpStatus.BAD_REQUEST, "CORPO_INVALIDO", "Não foi possível ler os dados enviados."));
    }

    @ExceptionHandler({MissingServletRequestPartException.class, MissingServletRequestParameterException.class})
    ResponseEntity<ProblemDetail> handleMissing(Exception e) {
        return ResponseEntity.badRequest().body(
                problem(HttpStatus.BAD_REQUEST, "DADOS_INVALIDOS", "Faltou enviar algum dado obrigatório."));
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ResponseEntity<ProblemDetail> handleTooLarge(MaxUploadSizeExceededException e) {
        return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE).body(
                problem(HttpStatus.CONTENT_TOO_LARGE, "ARQUIVO_GRANDE_DEMAIS", "O arquivo é maior que o permitido."));
    }

    private static ProblemDetail problem(HttpStatus status, String code, String detail) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty("code", code);
        return problem;
    }
}
