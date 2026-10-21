package br.com.temandei.requests.internal;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Dias uteis: segunda a sexta, menos os feriados nacionais da tabela {@code feriado} (carregada uma vez por hora). Os
 * lembretes so saem em dia util, entre 8h e 20h no fuso do escritorio.
 */
@Component
class BusinessCalendar {

    static final int WINDOW_START_HOUR = 8;
    static final int WINDOW_END_HOUR = 20;

    private static final long REFRESH_MILLIS = 3_600_000L;

    private record Loaded(Set<LocalDate> holidays, long loadedAt) {
    }

    private final JdbcClient jdbc;
    private final Set<LocalDate> fixedHolidays;
    private final AtomicReference<Loaded> cache = new AtomicReference<>();

    @org.springframework.beans.factory.annotation.Autowired
    BusinessCalendar(JdbcClient jdbc) {
        this.jdbc = jdbc;
        this.fixedHolidays = null;
    }

    /** Calendario com feriados fixos, sem banco: para testes da regra de datas. */
    BusinessCalendar(Set<LocalDate> holidays) {
        this.jdbc = null;
        this.fixedHolidays = holidays;
    }

    boolean isBusinessDay(LocalDate day) {
        DayOfWeek week = day.getDayOfWeek();
        return week != DayOfWeek.SATURDAY && week != DayOfWeek.SUNDAY && !holidays().contains(day);
    }

    /** O proprio dia, se for util, ou o primeiro dia util depois dele. */
    LocalDate onOrAfter(LocalDate day) {
        LocalDate d = day;
        while (!isBusinessDay(d)) {
            d = d.plusDays(1);
        }
        return d;
    }

    /** O proprio dia, se for util, ou o ultimo dia util antes dele. */
    LocalDate onOrBefore(LocalDate day) {
        LocalDate d = day;
        while (!isBusinessDay(d)) {
            d = d.minusDays(1);
        }
        return d;
    }

    private Set<LocalDate> holidays() {
        if (fixedHolidays != null) {
            return fixedHolidays;
        }
        Loaded loaded = cache.get();
        long now = System.currentTimeMillis();
        if (loaded == null || now - loaded.loadedAt() > REFRESH_MILLIS) {
            Set<LocalDate> fresh = Set.copyOf(jdbc.sql("select data from feriado").query(LocalDate.class).list());
            loaded = new Loaded(fresh, now);
            cache.set(loaded);
        }
        return loaded.holidays();
    }

    /** So para testes: forca a releitura da tabela. */
    void reload() {
        cache.set(null);
    }
}
