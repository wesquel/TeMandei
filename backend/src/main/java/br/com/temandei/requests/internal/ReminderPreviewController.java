package br.com.temandei.requests.internal;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.shared.tenant.TenantContext;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Previa das datas dos lembretes de um modelo: "se a solicitacao for criada em tal dia, com tal prazo, os lembretes saem em...".
 * Usa o MESMO {@link ReminderPlanner} que cria os lembretes de verdade (dia util, janela de horario do escritorio, fuso, feriados),
 * entao a tela do modelo nunca promete uma data que o sistema nao cumpre. Nao grava nada.
 */
@RestController
@RequestMapping("/api/lembretes")
class ReminderPreviewController {

    record StepInput(
            @NotNull @Pattern(regexp = "INICIO|PRAZO", message = "A referência do lembrete deve ser INICIO ou PRAZO.") String ref,
            @Min(value = -30, message = "O lembrete pode sair até 30 dias antes do prazo.")
            @Max(value = 90, message = "O lembrete pode sair até 90 dias depois.") int dias,
            boolean alertaContador) {
    }

    record PreviewInput(
            @Min(value = 1, message = "O prazo deve ser de pelo menos 1 dia.") @Max(value = 90, message = "O prazo pode ser de até 90 dias.") int prazoDias,
            @NotNull @Size(max = 10, message = "Use no máximo 10 lembretes.") List<@Valid StepInput> sequencia,
            LocalDate criadaEm) {
    }

    /** {@code ajuste}: NENHUM, DIA_UTIL_ANTERIOR (recuou) ou DIA_UTIL_SEGUINTE (avancou); {@code pulado}: MESMO_DIA ou JA_PASSOU. */
    record StepOutput(int ordem, String ref, int dias, boolean alertaContador, LocalDate data, int hora, String ajuste, String pulado) {
    }

    record Preview(LocalDate criadaEm, LocalDate prazo, int janelaInicio, int janelaFim, List<StepOutput> passos) {
    }

    private final RequestStore requests;
    private final ReminderStore reminders;
    private final BusinessCalendar calendar;
    private final Clock clock;
    private final TransactionTemplate tx;

    ReminderPreviewController(RequestStore requests, ReminderStore reminders, BusinessCalendar calendar, Clock clock,
                              PlatformTransactionManager txManager) {
        this.requests = requests;
        this.reminders = reminders;
        this.calendar = calendar;
        this.clock = clock;
        this.tx = new TransactionTemplate(txManager);
    }

    @PostMapping("/previa")
    Preview preview(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PreviewInput body) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(user.escritorioId()), () -> tx.execute(status -> {
            ZoneId zone = requests.officeZone(user.escritorioId());
            ReminderStore.Window window = reminders.officeWindow(user.escritorioId());
            LocalDate created = body.criadaEm() != null ? body.criadaEm() : clock.instant().atZone(zone).toLocalDate();
            LocalDate deadline = created.plusDays(body.prazoDias());
            // a solicitacao "e criada" no meio da janela de envio, para o primeiro aviso sair no mesmo dia (o caso normal)
            int hour = Math.max(window.start(), Math.min(10, window.end() - 1));
            var now = created.atTime(hour, 0).atZone(zone).toInstant();
            List<ReminderPlanner.Step> steps = body.sequencia().stream()
                    .map(s -> new ReminderPlanner.Step(s.ref(), s.dias(), s.alertaContador())).toList();
            List<StepOutput> out = ReminderPlanner.plan(steps, now, zone, deadline, calendar, window.start(), window.end()).stream()
                    .map(p -> {
                        LocalDate base = p.ref().equals("INICIO") ? created.plusDays(p.dias()) : deadline.plusDays(p.dias());
                        var at = p.at().atZone(zone);
                        LocalDate day = at.toLocalDate();
                        String adjust = day.isAfter(base) ? "DIA_UTIL_SEGUINTE" : day.isBefore(base) ? "DIA_UTIL_ANTERIOR" : "NENHUM";
                        return new StepOutput(p.ordem(), p.ref(), p.dias(), p.alertaContador(), day, at.getHour(), adjust, p.skipReason());
                    }).toList();
            return new Preview(created, deadline, window.start(), window.end(), out);
        }));
    }
}
