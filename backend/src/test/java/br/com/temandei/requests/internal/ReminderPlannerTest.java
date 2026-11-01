package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;

/** Regras de datas da sequencia de lembretes, sem banco e sem relogio real. */
class ReminderPlannerTest {

    private static final ZoneId SAO_PAULO = ZoneId.of("America/Sao_Paulo");
    private static final List<ReminderPlanner.Step> DEFAULT = List.of(
            new ReminderPlanner.Step("INICIO", 0, false), new ReminderPlanner.Step("INICIO", 2, false),
            new ReminderPlanner.Step("PRAZO", -1, false), new ReminderPlanner.Step("PRAZO", 0, false),
            new ReminderPlanner.Step("PRAZO", 1, false), new ReminderPlanner.Step("PRAZO", 3, true));

    private final BusinessCalendar calendar = new BusinessCalendar(Set.of(LocalDate.of(2026, 10, 12), LocalDate.of(2026, 11, 2)));

    private static Instant at(String dateTime) {
        return java.time.LocalDateTime.parse(dateTime).atZone(SAO_PAULO).toInstant();
    }

    private static String local(ReminderPlanner.Planned planned) {
        return ZonedDateTime.ofInstant(planned.at(), SAO_PAULO).toLocalDateTime().toString();
    }

    @Test
    void defaultSequenceFallsOnBusinessDaysAtNineAndTheEveNeverPassesTheDeadline() {
        // segunda 19/10 ao meio-dia, prazo segunda 26/10
        List<ReminderPlanner.Planned> plan = ReminderPlanner.plan(DEFAULT, at("2026-10-19T12:00"), SAO_PAULO,
                LocalDate.of(2026, 10, 26), calendar);

        assertThat(plan).extracting(ReminderPlannerTest::local).containsExactly(
                "2026-10-19T12:00",   // dia 0: sai logo, ainda dentro do horario
                "2026-10-21T09:00",   // +2 dias
                "2026-10-23T09:00",   // vespera caiu no domingo 25/10: recua para a sexta, nunca depois do prazo
                "2026-10-26T09:00",   // no prazo
                "2026-10-27T09:00",   // +1
                "2026-10-29T09:00");  // +3
        assertThat(plan).allMatch(p -> p.skipReason() == null);
        assertThat(plan.get(5).alertaContador()).isTrue();
    }

    @Test
    void createdAtNightTheFirstNoticeWaitsForTheNextBusinessMorning() {
        // sexta 23/10 as 21h: o primeiro aviso sai na segunda as 9h
        List<ReminderPlanner.Planned> plan = ReminderPlanner.plan(DEFAULT, at("2026-10-23T21:00"), SAO_PAULO,
                LocalDate.of(2026, 11, 6), calendar);
        assertThat(local(plan.get(0))).isEqualTo("2026-10-26T09:00");
        // +2 dias = domingo 25/10, vai para a segunda 26/10: mesmo dia do primeiro, entao nao se manda dois no mesmo dia
        assertThat(plan.get(1).skipReason()).isEqualTo("MESMO_DIA");
    }

    @Test
    void holidaysAreNotBusinessDays() {
        // prazo na terca 13/10, vespera na segunda 12/10 (feriado): recua para a sexta 09/10
        List<ReminderPlanner.Planned> plan = ReminderPlanner.plan(
                List.of(new ReminderPlanner.Step("PRAZO", -1, false)), at("2026-10-05T10:00"), SAO_PAULO,
                LocalDate.of(2026, 10, 13), calendar);
        assertThat(local(plan.get(0))).isEqualTo("2026-10-09T09:00");
    }

    @Test
    void stepsWhoseDayAlreadyPassedAreRecordedAsSkipped() {
        // prazo amanha: vespera = hoje (mesmo dia do dia 0), +2 ja passaria do prazo mas ainda e futuro
        List<ReminderPlanner.Planned> plan = ReminderPlanner.plan(DEFAULT, at("2026-10-19T12:00"), SAO_PAULO,
                LocalDate.of(2026, 10, 20), calendar);
        assertThat(plan.get(0).skipReason()).isNull();
        assertThat(plan.get(2).skipReason()).as("a vespera cai hoje, onde o dia 0 ja sai").isEqualTo("MESMO_DIA");

        // prazo ja vencido ontem: o que cai antes de hoje fica pulado
        List<ReminderPlanner.Planned> late = ReminderPlanner.plan(DEFAULT, at("2026-10-19T12:00"), SAO_PAULO,
                LocalDate.of(2026, 10, 16), calendar);
        assertThat(late.get(2).skipReason()).isEqualTo("JA_PASSOU");
        assertThat(late.get(3).skipReason()).isEqualTo("JA_PASSOU");
    }

    @Test
    void beforeEightTheFirstNoticeLeavesAtNine() {
        List<ReminderPlanner.Planned> plan = ReminderPlanner.plan(DEFAULT, at("2026-10-19T06:30"), SAO_PAULO,
                LocalDate.of(2026, 10, 26), calendar);
        assertThat(local(plan.get(0))).isEqualTo("2026-10-19T09:00");
    }

    @Test
    void replanningADeadlineTouchesOnlyTheStepsCountedFromTheDeadlineKeepingTheModelsOrder() {
        // sexta 30/10; prazo novo quinta 12/11 (a segunda 2/11 e feriado, so isso mexe no calendario)
        List<ReminderPlanner.Planned> plan = ReminderPlanner.planDeadlineSteps(DEFAULT, at("2026-10-30T12:00"), SAO_PAULO,
                LocalDate.of(2026, 11, 12), calendar, 8, 20);

        assertThat(plan).extracting(ReminderPlanner.Planned::ordem).as("ordem do modelo, sem os passos do inicio")
                .containsExactly(3, 4, 5, 6);
        assertThat(plan).extracting(ReminderPlannerTest::local).containsExactly(
                "2026-11-11T09:00",   // vespera
                "2026-11-12T09:00",   // no prazo
                "2026-11-13T09:00",   // +1
                "2026-11-16T09:00");  // +3 caiu no domingo 15/11: segue para a segunda
        assertThat(plan).allMatch(p -> p.ref().equals("PRAZO") && p.skipReason() == null);
        assertThat(plan.get(3).alertaContador()).isTrue();
    }

    @Test
    void replanningWithADeadlineAlreadyOverStillSkipsTheStepsWhoseDayPassed() {
        List<ReminderPlanner.Planned> plan = ReminderPlanner.planDeadlineSteps(DEFAULT, at("2026-10-30T12:00"), SAO_PAULO,
                LocalDate.of(2026, 10, 30), calendar, 8, 20);

        // +1 (sabado 31/10) e +3 (2/11, feriado) caem os dois na terca 3/11: so um lembrete por dia
        assertThat(plan).extracting(ReminderPlanner.Planned::skipReason).containsExactly("JA_PASSOU", null, null, "MESMO_DIA");
        assertThat(local(plan.get(1))).as("no dia do prazo, dentro do horario: sai agora").isEqualTo("2026-10-30T12:00");
    }
}
