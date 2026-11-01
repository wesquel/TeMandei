package br.com.temandei.identity.internal;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Locale;
import java.util.UUID;

import br.com.temandei.files.FileInspector;
import br.com.temandei.files.FileStorage;
import br.com.temandei.files.StorageKeys;
import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.identity.OfficeEvents;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * Configuracoes do escritorio: nome, fuso, dias de retencao dos arquivos, horario dos lembretes, remetente dos e-mails e
 * logo; mais o cancelamento (30 dias para exportar, depois exclusao total) e a reativacao. Qualquer usuario consulta; so
 * administradores alteram (SecurityConfig).
 */
@RestController
@RequestMapping("/api/escritorio")
class OfficeSettingsController {

    static final Duration CANCELLATION_GRACE = Duration.ofDays(30);
    private static final int LOGO_MAX_BYTES = 512 * 1024;

    record SettingsView(String nome, String fuso, int diasRetencao, int lembreteInicio, int lembreteFim, String remetenteNome,
                        String responderPara, boolean temLogo, Instant canceladoEm, Instant exclusaoEm, int diasParada) {
    }

    record SettingsInput(
            @NotBlank(message = "Informe o nome do escritório.") @Size(max = 120, message = "O nome é longo demais.") String nome,
            @NotBlank(message = "Escolha o fuso horário.") String fuso,
            @NotNull(message = "Informe os dias de retenção.") @Min(value = 7, message = "A retenção mínima é de 7 dias.")
            @Max(value = 365, message = "A retenção máxima é de 365 dias.") Integer diasRetencao,
            @NotNull(message = "Informe a hora inicial dos lembretes.") @Min(value = 0, message = "Hora inválida.")
            @Max(value = 22, message = "Hora inválida.") Integer lembreteInicio,
            @NotNull(message = "Informe a hora final dos lembretes.") @Min(value = 1, message = "Hora inválida.")
            @Max(value = 23, message = "Hora inválida.") Integer lembreteFim,
            @Size(max = 80, message = "O nome do remetente é longo demais.") String remetenteNome,
            @Email(message = "Informe um e-mail válido.") @Size(max = 200, message = "O e-mail é longo demais.") String responderPara,
            /** Atraso (em dias) a partir do qual a solicitacao vira "parada"; nulo mantem o valor atual. */
            @Min(value = 7, message = "O mínimo é de 7 dias.") @Max(value = 365, message = "O máximo é de 365 dias.")
            Integer diasParada) {
    }

    record CancelInput(@NotBlank(message = "Informe a sua senha para confirmar.") String senha) {
    }

    private final JdbcClient jdbc;
    private final TransactionTemplate tx;
    private final FileStorage storage;
    private final FileInspector inspector;
    private final AuthService auth;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    OfficeSettingsController(JdbcClient jdbc, PlatformTransactionManager txManager, FileStorage storage, FileInspector inspector,
                             AuthService auth, ApplicationEventPublisher events, Clock clock) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
        this.storage = storage;
        this.inspector = inspector;
        this.auth = auth;
        this.events = events;
        this.clock = clock;
    }

    @GetMapping
    SettingsView get(@AuthenticationPrincipal AuthenticatedUser user) {
        return inOffice(user, () -> tx.execute(status -> load(user.escritorioId())));
    }

    @PutMapping
    SettingsView update(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody SettingsInput input) {
        ZoneId zone = parseZone(input.fuso());
        if (input.lembreteInicio() >= input.lembreteFim()) {
            throw ApiException.badRequest("JANELA_INVALIDA", "A hora final dos lembretes precisa ser depois da inicial.");
        }
        SettingsView before = get(user);
        SettingsView after = inOffice(user, () -> tx.execute(status -> {
            jdbc.sql("""
                            update escritorio set nome = :nome, fuso = :fuso, dias_retencao = :dias, lembrete_inicio = :inicio,
                                                  lembrete_fim = :fim, remetente_nome = :remetente, responder_para = :responder,
                                                  dias_parada = coalesce(:parada, dias_parada)
                            where id = :id""")
                    .param("nome", input.nome().trim()).param("fuso", zone.getId()).param("dias", input.diasRetencao())
                    .param("inicio", input.lembreteInicio().shortValue()).param("fim", input.lembreteFim().shortValue())
                    .param("remetente", blankToNull(input.remetenteNome()), java.sql.Types.VARCHAR)
                    .param("responder", blankToNull(input.responderPara()), java.sql.Types.VARCHAR)
                    .param("parada", input.diasParada(), java.sql.Types.INTEGER)
                    .param("id", user.escritorioId()).update();
            return load(user.escritorioId());
        }));
        if (before.diasRetencao() != after.diasRetencao()) {
            events.publishEvent(new OfficeEvents.RetentionChanged(user.escritorioId()));
        }
        return after;
    }

    // ------------------------------------------------------------------------------------------ logo

    @GetMapping("/logo")
    ResponseEntity<byte[]> logo(@AuthenticationPrincipal AuthenticatedUser user) {
        String[] info = inOffice(user, () -> tx.execute(status -> jdbc
                .sql("select logo_chave, logo_tipo from escritorio where id = :id and logo_chave is not null")
                .param("id", user.escritorioId()).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional()
                .orElse(null)));
        if (info == null) {
            throw ApiException.notFound("SEM_LOGO", "O escritório ainda não tem logo.");
        }
        try (var in = storage.open(info[0])) {
            return ResponseEntity.ok().contentType(MediaType.parseMediaType(info[1])).header("X-Content-Type-Options", "nosniff")
                    .cacheControl(CacheControl.noCache().cachePrivate()).body(in.readAllBytes());
        } catch (IOException | RuntimeException e) {
            throw ApiException.notFound("SEM_LOGO", "O escritório ainda não tem logo.");
        }
    }

    @PostMapping("/logo")
    SettingsView uploadLogo(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam("arquivo") MultipartFile file)
            throws IOException {
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        String type = name.endsWith(".png") ? "image/png" : (name.endsWith(".jpg") || name.endsWith(".jpeg")) ? "image/jpeg" : null;
        if (type == null) {
            throw ApiException.badRequest("LOGO_TIPO", "Envie o logo em PNG ou JPG.");
        }
        if (file.isEmpty() || file.getSize() > LOGO_MAX_BYTES) {
            throw ApiException.badRequest("LOGO_TAMANHO", "O logo precisa ter até 512 KB.");
        }
        String key = StorageKeys.newKey();
        storage.put(key, file.getBytes());
        FileInspector.Verdict verdict = inspector.inspect(key, name);
        if (verdict instanceof FileInspector.Rejected rejected) {
            storage.delete(key);
            throw ApiException.badRequest("LOGO_INVALIDO", rejected.message());
        }
        String previous = inOffice(user, () -> tx.execute(status -> {
            String old = jdbc.sql("select logo_chave from escritorio where id = :id").param("id", user.escritorioId())
                    .query(String.class).optional().orElse(null);
            jdbc.sql("update escritorio set logo_chave = :chave, logo_tipo = :tipo where id = :id")
                    .param("chave", key).param("tipo", type).param("id", user.escritorioId()).update();
            return old;
        }));
        if (previous != null) {
            storage.delete(previous);
        }
        return get(user);
    }

    @DeleteMapping("/logo")
    SettingsView removeLogo(@AuthenticationPrincipal AuthenticatedUser user) {
        String previous = inOffice(user, () -> tx.execute(status -> {
            String old = jdbc.sql("select logo_chave from escritorio where id = :id").param("id", user.escritorioId())
                    .query(String.class).optional().orElse(null);
            jdbc.sql("update escritorio set logo_chave = null, logo_tipo = null where id = :id").param("id", user.escritorioId()).update();
            return old;
        }));
        if (previous != null) {
            storage.delete(previous);
        }
        return get(user);
    }

    // ---------------------------------------------------------------------------------- cancelamento

    /** Pede o cancelamento: 30 dias para exportar e depois exclusao total. Confirma com a senha de quem pede. */
    @PostMapping("/cancelamento")
    SettingsView cancel(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody CancelInput input) {
        auth.requirePassword(user, input.senha());
        Instant now = clock.instant();
        boolean changed = Boolean.TRUE.equals(inOffice(user, () -> tx.execute(status -> jdbc.sql("""
                        update escritorio set cancelado_em = :agora, exclusao_em = :exclusao, aviso_exclusao_em = null
                        where id = :id and cancelado_em is null""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .param("exclusao", OffsetDateTime.ofInstant(now.plus(CANCELLATION_GRACE), ZoneOffset.UTC))
                .param("id", user.escritorioId()).update() > 0)));
        if (changed) {
            events.publishEvent(new OfficeEvents.CancellationRequested(user.escritorioId()));
        }
        return get(user);
    }

    /** Desfaz o cancelamento enquanto os 30 dias nao acabaram. */
    @PostMapping("/reativacao")
    SettingsView reactivate(@AuthenticationPrincipal AuthenticatedUser user) {
        inOffice(user, () -> tx.execute(status -> jdbc.sql("""
                        update escritorio set cancelado_em = null, exclusao_em = null, aviso_exclusao_em = null where id = :id""")
                .param("id", user.escritorioId()).update()));
        return get(user);
    }

    // ----------------------------------------------------------------------------------------- apoio

    private SettingsView load(UUID office) {
        return jdbc.sql("""
                        select nome, fuso, dias_retencao, lembrete_inicio, lembrete_fim, remetente_nome, responder_para,
                               logo_chave is not null as tem_logo, cancelado_em, exclusao_em, dias_parada
                        from escritorio where id = :id""")
                .param("id", office)
                .query((rs, n) -> new SettingsView(rs.getString("nome"), rs.getString("fuso"), rs.getInt("dias_retencao"),
                        rs.getInt("lembrete_inicio"), rs.getInt("lembrete_fim"), rs.getString("remetente_nome"),
                        rs.getString("responder_para"), rs.getBoolean("tem_logo"), instant(rs.getObject("cancelado_em", OffsetDateTime.class)),
                        instant(rs.getObject("exclusao_em", OffsetDateTime.class)), rs.getInt("dias_parada")))
                .single();
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }

    private static ZoneId parseZone(String zone) {
        try {
            ZoneId parsed = ZoneId.of(zone.trim());
            if (!zone.contains("/")) {
                throw new IllegalArgumentException();
            }
            return parsed;
        } catch (RuntimeException e) {
            throw ApiException.badRequest("FUSO_INVALIDO", "Esse fuso horário não existe. Exemplo: America/Sao_Paulo.");
        }
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static <T> T inOffice(AuthenticatedUser user, java.util.function.Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(user.escritorioId()), action);
    }
}
