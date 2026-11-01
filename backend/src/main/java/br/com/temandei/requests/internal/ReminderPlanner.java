package br.com.temandei.requests.internal;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Transforma a sequencia do modelo (copiada para a solicitacao) em datas e horas de envio. Funcao pura: o relogio, o fuso e o
 * calendario entram como parametro, entao os testes rodam a sequencia inteira sem esperar.
 * <p>
 * Regras: cada passo cai no dia {@code INICIO + n} (dias depois de criar) ou {@code PRAZO + n}; fora de dia util vai para o
 * proximo dia util, exceto os passos ANTES do prazo, que recuam para o dia util anterior (a "vespera" nunca passa do prazo); o
 * envio e as 9h no fuso do escritorio; no maximo um lembrete por dia; passos cujo dia ja passou ficam registrados como pulados.
 */
final class ReminderPlanner {

    static final int SEND_HOUR = 9;

    private ReminderPlanner() {
    }

    record Step(String ref, int dias, boolean alertaContador) {
    }

    /** {@code skipReason} nao nulo = o passo nasce pulado ({@code at} so serve de referencia). */
    record Planned(int ordem, String ref, int dias, boolean alertaContador, Instant at, String skipReason) {
    }

    static List<Planned> plan(List<Step> steps, Instant now, ZoneId zone, LocalDate deadline, BusinessCalendar calendar) {
        return plan(steps, now, zone, deadline, calendar, BusinessCalendar.WINDOW_START_HOUR, BusinessCalendar.WINDOW_END_HOUR);
    }

    /** O horario de envio e as 9h, ajustado para dentro da janela do escritorio (inicio inclusive, fim exclusive). */
    static int sendHour(int windowStart, int windowEnd) {
        return Math.max(windowStart, Math.min(SEND_HOUR, windowEnd - 1));
    }

    static List<Planned> plan(List<Step> steps, Instant now, ZoneId zone, LocalDate deadline, BusinessCalendar calendar,
                              int windowStart, int windowEnd) {
        return plan(steps, now, zone, deadline, calendar, windowStart, windowEnd, false);
    }

    /**
     * Refaz so os passos contados a partir do PRAZO, depois de mudar o prazo ou reabrir. A {@code ordem} continua a do modelo (a
     * posicao na lista inteira), e os passos do INICIO ficam de fora, inclusive da regra de um lembrete por dia.
     */
    static List<Planned> planDeadlineSteps(List<Step> steps, Instant now, ZoneId zone, LocalDate deadline,
                                           BusinessCalendar calendar, int windowStart, int windowEnd) {
        return plan(steps, now, zone, deadline, calendar, windowStart, windowEnd, true);
    }

    private static List<Planned> plan(List<Step> steps, Instant now, ZoneId zone, LocalDate deadline, BusinessCalendar calendar,
                                      int windowStart, int windowEnd, boolean deadlineOnly) {
        int sendHour = sendHour(windowStart, windowEnd);
        ZonedDateTime local = now.atZone(zone);
        LocalDate today = local.toLocalDate();
        Set<LocalDate> usedDays = new HashSet<>();
        List<Planned> out = new ArrayList<>();
        int order = 0;
        for (Step step : steps) {
            order++;
            if (deadlineOnly && !step.ref().equals("PRAZO")) {
                continue;
            }
            boolean initial = step.ref().equals("INICIO") && step.dias() == 0;
            LocalDate base = step.ref().equals("INICIO") ? today.plusDays(step.dias()) : deadline.plusDays(step.dias());
            boolean beforeDeadline = step.ref().equals("PRAZO") && step.dias() < 0;
            LocalDate day = beforeDeadline ? calendar.onOrBefore(base) : calendar.onOrAfter(base);

            Instant at = sendAt(day, zone, sendHour);
            String skip = null;
            if (day.isBefore(today)) {
                skip = "JA_PASSOU";
            } else if (day.equals(today)) {
                int hour = local.getHour();
                if (hour >= windowStart && hour < windowEnd) {
                    at = now;
                } else if (hour >= windowEnd) {
                    if (initial) {
                        // o primeiro aviso nao se perde por ter criado a solicitacao depois do horario: sai no proximo dia util
                        day = calendar.onOrAfter(today.plusDays(1));
                        at = sendAt(day, zone, sendHour);
                    } else {
                        skip = "JA_PASSOU";
                    }
                }
                // antes das 8h: fica as 9h de hoje (ja calculado)
            }
            if (skip == null && !usedDays.add(day)) {
                skip = "MESMO_DIA";
            }
            out.add(new Planned(order, step.ref(), step.dias(), step.alertaContador(), at, skip));
        }
        return out;
    }

    static Instant sendAt(LocalDate day, ZoneId zone, int hour) {
        return day.atTime(LocalTime.of(hour, 0)).atZone(zone).toInstant();
    }
}
