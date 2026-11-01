package br.com.temandei.requests.internal;

import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.shared.tenant.SystemJdbc;
import br.com.temandei.shared.tenant.SystemScope;

import java.util.concurrent.atomic.AtomicBoolean;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Lembretes e envios. Tudo roda no escritorio da transacao (RLS); as unicas consultas que atravessam escritorios sao as
 * marcadas com {@link SystemScope}, que devolvem so identificadores para o job abrir uma transacao por escritorio.
 */
@Repository
class ReminderStore {

    record ReminderRow(UUID id, UUID solicitacaoId, int ordem, String referencia, int dias, boolean alertaContador,
                       Instant programadoPara, String status, String motivo, int tentativas, Instant enviadoEm) {
    }

    record ShipmentRow(UUID id, UUID solicitacaoId, UUID lembreteId, String tipo, UUID contatoId, UUID usuarioId,
                       String destinatario, LocalDate dia, Integer passo) {
    }

    /** Dono de um e-mail ja enviado, para tratar bounce e reclamacao. */
    record ShipmentOwner(UUID escritorioId, UUID contatoId) {
    }

    private static final RowMapper<ReminderRow> REMINDER = (rs, n) -> new ReminderRow(
            rs.getObject("id", UUID.class), rs.getObject("solicitacao_id", UUID.class), rs.getInt("ordem"),
            rs.getString("referencia"), rs.getInt("dias"), rs.getBoolean("alerta_contador"),
            rs.getObject("programado_para", OffsetDateTime.class).toInstant(), rs.getString("status"),
            rs.getString("motivo"), rs.getInt("tentativas"), instant(rs.getObject("enviado_em", OffsetDateTime.class)));

    private static final RowMapper<ShipmentRow> SHIPMENT = (rs, n) -> new ShipmentRow(
            rs.getObject("id", UUID.class), rs.getObject("solicitacao_id", UUID.class),
            rs.getObject("lembrete_id", UUID.class), rs.getString("tipo"), rs.getObject("contato_id", UUID.class),
            rs.getObject("usuario_id", UUID.class), rs.getString("destinatario"), rs.getObject("dia", LocalDate.class),
            rs.getObject("passo", Integer.class));

    private static final Logger LOG = LoggerFactory.getLogger(ReminderStore.class);

    private final JdbcClient jdbc;
    private final ObjectProvider<SystemJdbc> system;
    private final AtomicBoolean warnedNoSystemDb = new AtomicBoolean();

    ReminderStore(JdbcClient jdbc, ObjectProvider<SystemJdbc> system) {
        this.jdbc = jdbc;
        this.system = system;
    }

    // ------------------------------------------------------------------ descoberta (entre escritorios)

    /**
     * Escritorios com algo para fazer agora: lembrete vencido, envio na fila, resumo diario por mandar (depois das 8h locais)
     * ou recorrencia do mes por rodar. So ids: o trabalho em si roda depois, escritorio por escritorio.
     */
    @SystemScope
    List<UUID> officesWithWork(Instant now) {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            if (warnedNoSystemDb.compareAndSet(false, true)) {
                LOG.warn("temandei.system-db.url nao esta configurado: lembretes, avisos ao escritorio e recorrencias NAO vao rodar");
            }
            return List.of();
        }
        return db.client().sql("""
                        select escritorio_id from lembrete where status = 'PENDENTE' and programado_para <= :agora
                        union
                        select escritorio_id from notificacao_envio where status = 'PENDENTE'
                        union
                        select e.id from escritorio e
                        where e.criado_em > :agora - interval '15 days'
                          and exists (select 1 from usuario u where u.escritorio_id = e.id and u.papel = 'ADMIN' and u.dicas_inicio)
                          and exists (select 1 from (values (0), (1), (3), (7), (12)) s(d)
                                      where :agora >= e.criado_em + s.d * interval '1 day'
                                        and :agora < e.criado_em + (s.d + case when s.d = 0 then 1 else 2 end) * interval '1 day'
                                        and not exists (select 1 from notificacao_envio n where n.escritorio_id = e.id
                                                        and n.tipo = 'ONBOARDING' and n.passo = s.d))
                        union
                        select e.id from escritorio e
                        where extract(hour from (:agora at time zone e.fuso)) >= 8
                          and exists (select 1 from usuario u where u.escritorio_id = e.id and u.resumo_diario)
                          and not exists (select 1 from notificacao_envio n where n.escritorio_id = e.id
                                          and n.tipo = 'RESUMO_DIARIO' and n.dia = (:agora at time zone e.fuso)::date)
                        union
                        select r.escritorio_id from recorrencia r join escritorio e on e.id = r.escritorio_id
                        where r.ativa and extract(day from (:agora at time zone e.fuso)) >= r.dia_do_mes
                          and extract(hour from (:agora at time zone e.fuso)) >= 8
                          and r.ultima_competencia is distinct from to_char(:agora at time zone e.fuso, 'YYYY-MM')""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .query(UUID.class).list();
    }

    /** Dono de um e-mail ja enviado (para o bounce): escritorio e contato. Vazio se o id do provedor for desconhecido. */
    @SystemScope
    Optional<ShipmentOwner> shipmentOwner(String providerMessageId) {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            return Optional.empty();
        }
        return db.client().sql("""
                        select escritorio_id, contato_id from notificacao_envio
                        where provider_message_id = :id and contato_id is not null limit 1""")
                .param("id", providerMessageId)
                .query((rs, n) -> new ShipmentOwner(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class))).optional();
    }

    // -------------------------------------------------------------------------------- lembretes

    void insertReminder(UUID office, UUID requestId, ReminderPlanner.Planned planned) {
        jdbc.sql("""
                        insert into lembrete (id, escritorio_id, solicitacao_id, ordem, referencia, dias, alerta_contador,
                                              programado_para, status, motivo)
                        values (:id, :e, :s, :ordem, :ref, :dias, :alerta, :quando, :status, :motivo)""")
                .param("id", UUID.randomUUID()).param("e", office).param("s", requestId).param("ordem", planned.ordem())
                .param("ref", planned.ref()).param("dias", planned.dias()).param("alerta", planned.alertaContador())
                .param("quando", OffsetDateTime.ofInstant(planned.at(), ZoneOffset.UTC))
                .param("status", planned.skipReason() == null ? "PENDENTE" : "PULADO")
                .param("motivo", planned.skipReason(), Types.VARCHAR).update();
    }

    List<ReminderRow> remindersOf(UUID office, UUID requestId) {
        return jdbc.sql("select * from lembrete where solicitacao_id = :s and escritorio_id = :e order by ordem")
                .param("s", requestId).param("e", office).query(REMINDER).list();
    }

    /** Pega os vencidos travando as linhas; outro processo que passe pelo mesmo ponto pula o que ja esta em uso. */
    List<ReminderRow> lockDue(UUID office, Instant now, int limit) {
        return jdbc.sql("""
                        select * from lembrete where escritorio_id = :e and status = 'PENDENTE' and programado_para <= :agora
                        order by programado_para, ordem limit :lim for update skip locked""")
                .param("e", office).param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("lim", limit)
                .query(REMINDER).list();
    }

    /** Ja existe um lembrete mais adiante na sequencia, vencido ou enviado, que cobre este (queda do servidor, fim de semana). */
    boolean supersededByLater(UUID office, UUID requestId, int order, Instant now) {
        return jdbc.sql("""
                        select exists(select 1 from lembrete where solicitacao_id = :s and escritorio_id = :e and ordem > :ordem
                          and (status = 'ENVIADO' or (status = 'PENDENTE' and programado_para <= :agora)))""")
                .param("s", requestId).param("e", office).param("ordem", order)
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).query(Boolean.class).single();
    }

    void finishReminder(UUID office, UUID id, String status, String reason, Instant now) {
        jdbc.sql("""
                        update lembrete set status = :status, motivo = :motivo, atualizado_em = now(),
                                            enviado_em = case when :status = 'ENVIADO' then :agora else enviado_em end
                        where id = :id and escritorio_id = :e""")
                .param("status", status).param("motivo", reason, Types.VARCHAR)
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("id", id).param("e", office).update();
    }

    void rescheduleReminder(UUID office, UUID id, Instant at, int attempts, String reason) {
        jdbc.sql("""
                        update lembrete set programado_para = :quando, tentativas = :tentativas, motivo = :motivo,
                                            atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("quando", OffsetDateTime.ofInstant(at, ZoneOffset.UTC)).param("tentativas", attempts)
                .param("motivo", reason, Types.VARCHAR).param("id", id).param("e", office).update();
    }

    int cancelPending(UUID office, UUID requestId, String reason) {
        return jdbc.sql("""
                        update lembrete set status = 'CANCELADO', motivo = :motivo, atualizado_em = now()
                        where solicitacao_id = :s and escritorio_id = :e and status = 'PENDENTE'""")
                .param("motivo", reason).param("s", requestId).param("e", office).update();
    }

    /**
     * Prazo novo (ou solicitacao reaberta): os passos contados a partir do PRAZO voltam a valer com as datas novas, mesmo os que ja
     * tinham sido enviados ou cancelados. Os contados a partir do INICIO nao mudam. O historico dos envios fica em
     * {@code notificacao_envio}.
     */
    void replanDeadlineReminders(UUID office, UUID requestId, List<ReminderPlanner.Planned> planned) {
        for (ReminderPlanner.Planned p : planned) {
            jdbc.sql("""
                            update lembrete set programado_para = :quando, status = :status, motivo = :motivo, tentativas = 0,
                                   enviado_em = null, atualizado_em = now()
                            where solicitacao_id = :s and escritorio_id = :e and ordem = :ordem and referencia = 'PRAZO'""")
                    .param("quando", OffsetDateTime.ofInstant(p.at(), ZoneOffset.UTC))
                    .param("status", p.skipReason() == null ? "PENDENTE" : "PULADO")
                    .param("motivo", p.skipReason(), Types.VARCHAR)
                    .param("s", requestId).param("e", office).param("ordem", p.ordem()).update();
        }
    }

    boolean isPaused(UUID office, UUID requestId) {
        return jdbc.sql("select lembretes_pausados from solicitacao where id = :s and escritorio_id = :e")
                .param("s", requestId).param("e", office).query(Boolean.class).optional().orElse(false);
    }

    void setPaused(UUID office, UUID requestId, boolean paused) {
        jdbc.sql("update solicitacao set lembretes_pausados = :p where id = :s and escritorio_id = :e")
                .param("p", paused).param("s", requestId).param("e", office).update();
    }

    // -------------------------------------------------------------------------------- envios

    UUID insertShipment(UUID office, UUID requestId, UUID reminderId, String type, UUID contactId, UUID userId,
                        String recipient, LocalDate day, String status) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                        insert into notificacao_envio (id, escritorio_id, solicitacao_id, lembrete_id, tipo, contato_id,
                                                       usuario_id, destinatario, dia, status)
                        values (:id, :e, :s, :l, :tipo, :c, :u, :dest, :dia, :status)""")
                .param("id", id).param("e", office).param("s", requestId, Types.OTHER).param("l", reminderId, Types.OTHER)
                .param("tipo", type).param("c", contactId, Types.OTHER).param("u", userId, Types.OTHER)
                .param("dest", recipient, Types.VARCHAR).param("dia", day, Types.DATE).param("status", status).update();
        return id;
    }

    /** Registra um e-mail que acabou de sair (com o id do provedor, para casar bounce e reclamacao depois). */
    void recordSent(UUID office, UUID requestId, UUID reminderId, String type, UUID contactId, UUID userId,
                    String recipient, String providerMessageId, Instant now) {
        jdbc.sql("""
                        insert into notificacao_envio (id, escritorio_id, solicitacao_id, lembrete_id, tipo, contato_id,
                                                       usuario_id, destinatario, status, provider_message_id, enviado_em)
                        values (:id, :e, :s, :l, :tipo, :c, :u, :dest, 'ENVIADO', :msg, :agora)""")
                .param("id", UUID.randomUUID()).param("e", office).param("s", requestId, Types.OTHER)
                .param("l", reminderId, Types.OTHER).param("tipo", type).param("c", contactId, Types.OTHER)
                .param("u", userId, Types.OTHER).param("dest", recipient, Types.VARCHAR)
                .param("msg", providerMessageId, Types.VARCHAR).param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .update();
    }

    /** Um resumo por usuario por dia; devolve falso quando o dia ja tem resumo (o job pode rodar de novo sem duplicar). */
    boolean insertDailySummary(UUID office, UUID userId, String recipient, LocalDate day, String status) {
        return jdbc.sql("""
                        insert into notificacao_envio (id, escritorio_id, tipo, usuario_id, destinatario, dia, status)
                        values (:id, :e, 'RESUMO_DIARIO', :u, :dest, :dia, :status)
                        on conflict do nothing""")
                .param("id", UUID.randomUUID()).param("e", office).param("u", userId).param("dest", recipient)
                .param("dia", day).param("status", status).update() > 0;
    }

    /** Um e-mail de onboarding por usuario e dia da sequencia; falso quando ja existe (o job pode rodar de novo sem duplicar). */
    boolean insertOnboarding(UUID office, UUID userId, String recipient, int step) {
        return jdbc.sql("""
                        insert into notificacao_envio (id, escritorio_id, tipo, usuario_id, destinatario, passo, status)
                        values (:id, :e, 'ONBOARDING', :u, :dest, :passo, 'PENDENTE')
                        on conflict do nothing""")
                .param("id", UUID.randomUUID()).param("e", office).param("u", userId).param("dest", recipient)
                .param("passo", step).update() > 0;
    }

    record SenderRow(String nome, String responderPara) {
    }

    /** Remetente configurado pelo escritorio (nome que aparece e para onde vao as respostas); campos nulos = padrao. */
    Optional<SenderRow> officeSender(UUID office) {
        return jdbc.sql("select remetente_nome, responder_para from escritorio where id = :e").param("e", office)
                .query((rs, n) -> new SenderRow(rs.getString(1), rs.getString(2))).optional();
    }

    record Window(int start, int end) {
        int sendHour() {
            return ReminderPlanner.sendHour(start, end);
        }
    }

    /** Horario em que o escritorio aceita mandar lembretes (hora cheia, fuso do escritorio). */
    Window officeWindow(UUID office) {
        return jdbc.sql("select lembrete_inicio, lembrete_fim from escritorio where id = :e").param("e", office)
                .query((rs, n) -> new Window(rs.getInt(1), rs.getInt(2))).optional()
                .orElse(new Window(BusinessCalendar.WINDOW_START_HOUR, BusinessCalendar.WINDOW_END_HOUR));
    }

    Optional<UUID> creatorOf(UUID office, UUID requestId) {
        return jdbc.sql("select criado_por from solicitacao where id = :s and escritorio_id = :e")
                .param("s", requestId).param("e", office).query(UUID.class).optional();
    }

    List<ShipmentRow> lockQueue(UUID office, int limit) {
        return jdbc.sql("""
                        select * from notificacao_envio where escritorio_id = :e and status = 'PENDENTE'
                        order by criado_em limit :lim for update skip locked""")
                .param("e", office).param("lim", limit).query(SHIPMENT).list();
    }

    void finishShipment(UUID office, UUID id, String status, String providerMessageId, String error, Instant now) {
        jdbc.sql("""
                        update notificacao_envio set status = :status, provider_message_id = :msg, erro = :erro,
                                                     enviado_em = :agora
                        where id = :id and escritorio_id = :e""")
                .param("status", status).param("msg", providerMessageId, Types.VARCHAR).param("erro", error, Types.VARCHAR)
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("id", id).param("e", office).update();
    }

    /** Lembretes automaticos que o contato recebeu desde {@code since} (de qualquer solicitacao): base do limite semanal. */
    int remindersSentTo(UUID office, UUID contactId, Instant since) {
        return jdbc.sql("""
                        select count(*) from notificacao_envio where escritorio_id = :e and contato_id = :c
                          and tipo = 'LEMBRETE' and status = 'ENVIADO' and enviado_em >= :desde""")
                .param("e", office).param("c", contactId).param("desde", OffsetDateTime.ofInstant(since, ZoneOffset.UTC))
                .query(Integer.class).single();
    }

    // --------------------------------------------------------------------------- bounce / reclamacao

    void noteShipmentError(UUID office, String providerMessageId, String reason) {
        jdbc.sql("update notificacao_envio set erro = :erro where escritorio_id = :e and provider_message_id = :id")
                .param("erro", reason, Types.VARCHAR).param("e", office).param("id", providerMessageId).update();
    }

    Optional<UUID> requestOfShipment(UUID office, String providerMessageId) {
        return jdbc.sql("""
                        select solicitacao_id from notificacao_envio
                        where escritorio_id = :e and provider_message_id = :id and solicitacao_id is not null limit 1""")
                .param("e", office).param("id", providerMessageId).query(UUID.class).optional();
    }

    // ---------------------------------------------------------------------------------- recorrencia

    record RecurrenceRow(UUID id, UUID modeloId, String nome, String etiqueta, int diaDoMes, int prazoDias, boolean ativa,
                         String ultimaCompetencia) {
    }

    private static final RowMapper<RecurrenceRow> RECURRENCE = (rs, n) -> new RecurrenceRow(
            rs.getObject("id", UUID.class), rs.getObject("modelo_id", UUID.class), rs.getString("nome"),
            rs.getString("etiqueta"), rs.getInt("dia_do_mes"), rs.getInt("prazo_dias"), rs.getBoolean("ativa"),
            rs.getString("ultima_competencia"));

    List<RecurrenceRow> recurrences(UUID office) {
        return jdbc.sql("select * from recorrencia where escritorio_id = :e order by criado_em")
                .param("e", office).query(RECURRENCE).list();
    }

    Optional<RecurrenceRow> findRecurrence(UUID office, UUID id) {
        return jdbc.sql("select * from recorrencia where id = :id and escritorio_id = :e")
                .param("id", id).param("e", office).query(RECURRENCE).optional();
    }

    void insertRecurrence(UUID office, UUID id, UUID templateId, String name, String tag, int day, int deadlineDays) {
        jdbc.sql("""
                        insert into recorrencia (id, escritorio_id, modelo_id, nome, etiqueta, dia_do_mes, prazo_dias)
                        values (:id, :e, :m, :nome, :tag, :dia, :prazo)""")
                .param("id", id).param("e", office).param("m", templateId).param("nome", name, Types.VARCHAR)
                .param("tag", tag, Types.VARCHAR).param("dia", day).param("prazo", deadlineDays).update();
    }

    boolean updateRecurrence(UUID office, UUID id, String name, String tag, int day, int deadlineDays, boolean active) {
        return jdbc.sql("""
                        update recorrencia set nome = :nome, etiqueta = :tag, dia_do_mes = :dia, prazo_dias = :prazo,
                                               ativa = :ativa
                        where id = :id and escritorio_id = :e""")
                .param("nome", name, Types.VARCHAR).param("tag", tag, Types.VARCHAR).param("dia", day)
                .param("prazo", deadlineDays).param("ativa", active).param("id", id).param("e", office).update() > 0;
    }

    boolean deleteRecurrence(UUID office, UUID id) {
        return jdbc.sql("delete from recorrencia where id = :id and escritorio_id = :e")
                .param("id", id).param("e", office).update() > 0;
    }

    /** Recorrencias ativas que ainda nao fecharam o mes {@code competence} e ja chegaram no dia combinado. */
    List<RecurrenceRow> dueRecurrences(UUID office, String competence, int dayOfMonth) {
        return jdbc.sql("""
                        select * from recorrencia where escritorio_id = :e and ativa and dia_do_mes <= :dia
                          and ultima_competencia is distinct from :comp order by criado_em""")
                .param("e", office).param("dia", dayOfMonth).param("comp", competence).query(RECURRENCE).list();
    }

    /** Reserva (recorrencia, mes, cliente); falso se ja foi feito, o que torna o job seguro de repetir. */
    boolean claimExecution(UUID office, UUID recurrenceId, String competence, UUID clientId) {
        return jdbc.sql("""
                        insert into recorrencia_execucao (recorrencia_id, escritorio_id, competencia, cliente_id)
                        values (:r, :e, :comp, :c) on conflict do nothing""")
                .param("r", recurrenceId).param("e", office).param("comp", competence).param("c", clientId).update() > 0;
    }

    void finishExecution(UUID office, UUID recurrenceId, String competence, UUID clientId, UUID requestId, String reason) {
        jdbc.sql("""
                        update recorrencia_execucao set solicitacao_id = :s, motivo = :motivo
                        where recorrencia_id = :r and escritorio_id = :e and competencia = :comp and cliente_id = :c""")
                .param("s", requestId, Types.OTHER).param("motivo", reason, Types.VARCHAR).param("r", recurrenceId)
                .param("e", office).param("comp", competence).param("c", clientId).update();
    }

    void closeCompetence(UUID office, UUID recurrenceId, String competence) {
        jdbc.sql("update recorrencia set ultima_competencia = :comp where id = :r and escritorio_id = :e")
                .param("comp", competence).param("r", recurrenceId).param("e", office).update();
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }
}
