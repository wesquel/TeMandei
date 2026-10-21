package br.com.temandei.clients.internal;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Acesso a {@code cliente} e {@code contato}. O isolamento entre escritorios vem do RLS. */
@Repository
class ClientStore {

    private static final String SEP = String.valueOf((char) 31);

    record ClientRow(UUID id, String nome, List<String> etiquetas, Instant arquivadoEm, int totalContatos,
                     String principalNome, String principalEmail, String principalTelefone) {

        boolean arquivado() {
            return arquivadoEm != null;
        }
    }

    record ContactRow(UUID id, UUID clienteId, String nome, String email, String telefone, String canalPreferido,
                      boolean principal, boolean recusouMensagens, boolean emailInvalido) {
    }

    private static final RowMapper<ClientRow> CLIENT = (rs, n) -> new ClientRow(
            rs.getObject("id", UUID.class), rs.getString("nome"), tags(rs, "etiquetas"),
            instant(rs.getObject("arquivado_em", OffsetDateTime.class)), rs.getInt("total_contatos"),
            rs.getString("principal_nome"), rs.getString("principal_email"), rs.getString("principal_telefone"));

    private static final RowMapper<ContactRow> CONTACT = (rs, n) -> new ContactRow(
            rs.getObject("id", UUID.class), rs.getObject("cliente_id", UUID.class), rs.getString("nome"),
            rs.getString("email"), rs.getString("telefone"), rs.getString("canal_preferido"),
            rs.getBoolean("principal"), rs.getBoolean("recusou_mensagens"), rs.getObject("email_invalido_em") != null);

    private static final String CLIENT_SELECT = """
            select c.id, c.nome, c.etiquetas, c.arquivado_em,
                   (select count(*) from contato x where x.cliente_id = c.id) as total_contatos,
                   p.nome as principal_nome, p.email as principal_email, p.telefone as principal_telefone
            from cliente c left join contato p on p.cliente_id = c.id and p.principal""";

    private final JdbcClient jdbc;

    ClientStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    // ------------------------------------------------------------------ clientes

    void insertClient(UUID office, UUID id, String nome, List<String> etiquetas) {
        jdbc.sql("""
                        insert into cliente (id, escritorio_id, nome, etiquetas)
                        values (:id, :e, :nome, string_to_array(:tags, chr(31)))""")
                .param("id", id).param("e", office).param("nome", nome).param("tags", String.join(SEP, etiquetas))
                .update();
    }

    boolean updateClient(UUID office, UUID id, String nome, List<String> etiquetas) {
        return jdbc.sql("""
                        update cliente set nome = :nome, etiquetas = string_to_array(:tags, chr(31)),
                                           atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("nome", nome).param("tags", String.join(SEP, etiquetas)).param("id", id).param("e", office)
                .update() > 0;
    }

    boolean setArchived(UUID office, UUID id, Instant when) {
        return jdbc.sql("""
                        update cliente set arquivado_em = :quando, atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("quando", when == null ? null : OffsetDateTime.ofInstant(when, ZoneOffset.UTC),
                        Types.TIMESTAMP_WITH_TIMEZONE)
                .param("id", id).param("e", office)
                .update() > 0;
    }

    Optional<ClientRow> findClient(UUID office, UUID id) {
        return jdbc.sql(CLIENT_SELECT + " where c.id = :id and c.escritorio_id = :e")
                .param("id", id).param("e", office).query(CLIENT).optional();
    }

    Optional<ClientRow> findActiveByName(UUID office, String nome) {
        return jdbc.sql(CLIENT_SELECT
                        + " where c.escritorio_id = :e and lower(c.nome) = lower(:nome) and c.arquivado_em is null")
                .param("e", office).param("nome", nome).query(CLIENT).optional();
    }

    /** @param archived "ATIVOS", "ARQUIVADOS" ou "TODOS" */
    List<ClientRow> search(UUID office, String term, String tag, String archived, int limit, int offset) {
        return jdbc.sql(CLIENT_SELECT + " " + filter(term, tag, archived) + " order by lower(c.nome) limit :lim offset :off")
                .params(filterParams(office, term, tag))
                .param("lim", limit).param("off", offset)
                .query(CLIENT).list();
    }

    long count(UUID office, String term, String tag, String archived) {
        return jdbc.sql("select count(*) from cliente c " + filter(term, tag, archived))
                .params(filterParams(office, term, tag))
                .query(Long.class).single();
    }

    List<String> distinctTags(UUID office) {
        return jdbc.sql("""
                        select distinct t from cliente c, unnest(c.etiquetas) as t
                        where c.escritorio_id = :e and c.arquivado_em is null order by t""")
                .param("e", office).query(String.class).list();
    }

    private static String filter(String term, String tag, String archived) {
        StringBuilder where = new StringBuilder("where c.escritorio_id = :e");
        switch (archived) {
            case "ARQUIVADOS" -> where.append(" and c.arquivado_em is not null");
            case "TODOS" -> { }
            default -> where.append(" and c.arquivado_em is null");
        }
        if (term != null) {
            where.append(" and (c.nome ilike :term escape '\\'")
                    .append(" or exists (select 1 from contato x where x.cliente_id = c.id")
                    .append(" and (x.nome ilike :term escape '\\' or x.email ilike :term escape '\\'")
                    .append(" or x.telefone like :term escape '\\')))");
        }
        if (tag != null) {
            where.append(" and exists (select 1 from unnest(c.etiquetas) t where lower(t) = lower(:tag))");
        }
        return where.toString();
    }

    private static java.util.Map<String, Object> filterParams(UUID office, String term, String tag) {
        java.util.Map<String, Object> params = new java.util.HashMap<>();
        params.put("e", office);
        if (term != null) {
            params.put("term", "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
        }
        if (tag != null) {
            params.put("tag", tag);
        }
        return params;
    }

    // ------------------------------------------------------------------ contatos

    List<ContactRow> contacts(UUID office, UUID clientId) {
        return jdbc.sql("""
                        select * from contato where cliente_id = :c and escritorio_id = :e
                        order by principal desc, lower(nome)""")
                .param("c", clientId).param("e", office).query(CONTACT).list();
    }

    Optional<ContactRow> findContact(UUID office, UUID clientId, UUID contactId) {
        return jdbc.sql("select * from contato where id = :id and cliente_id = :c and escritorio_id = :e")
                .param("id", contactId).param("c", clientId).param("e", office).query(CONTACT).optional();
    }

    void insertContact(UUID office, UUID clientId, UUID id, String nome, String email, String telefone, String canal,
                       boolean principal, boolean recusou) {
        jdbc.sql("""
                        insert into contato (id, escritorio_id, cliente_id, nome, email, telefone, canal_preferido,
                                             principal, recusou_mensagens)
                        values (:id, :e, :c, :nome, :email, :tel, :canal, :principal, :recusou)""")
                .param("id", id).param("e", office).param("c", clientId).param("nome", nome)
                .param("email", email).param("tel", telefone).param("canal", canal)
                .param("principal", principal).param("recusou", recusou)
                .update();
    }

    boolean updateContact(UUID office, UUID clientId, UUID id, String nome, String email, String telefone, String canal,
                          boolean recusou) {
        return jdbc.sql("""
                        update contato set nome = :nome, telefone = :tel, canal_preferido = :canal,
                                           recusou_mensagens = :recusou,
                                           -- trocar o endereco perdoa o bounce anterior; repetir o mesmo mantem
                                           email_invalido_em = case when lower(coalesce(email, '')) = lower(coalesce(:email, ''))
                                                                    then email_invalido_em end,
                                           email_invalido_motivo = case when lower(coalesce(email, '')) = lower(coalesce(:email, ''))
                                                                        then email_invalido_motivo end,
                                           email = :email
                        where id = :id and cliente_id = :c and escritorio_id = :e""")
                .param("nome", nome).param("email", email).param("tel", telefone).param("canal", canal)
                .param("recusou", recusou).param("id", id).param("c", clientId).param("e", office)
                .update() > 0;
    }

    /** Bounce permanente. Confere o endereco para nao punir quem ja corrigiu o e-mail depois do envio. */
    boolean markEmailInvalid(UUID office, UUID contactId, String address, String reason, Instant when) {
        return jdbc.sql("""
                        update contato set email_invalido_em = :quando, email_invalido_motivo = :motivo
                        where id = :id and escritorio_id = :e and lower(email) = lower(:email)""")
                .param("quando", java.sql.Timestamp.from(when)).param("motivo", reason, Types.VARCHAR)
                .param("id", contactId).param("e", office).param("email", address).update() > 0;
    }

    boolean markRefused(UUID office, UUID contactId) {
        return jdbc.sql("update contato set recusou_mensagens = true where id = :id and escritorio_id = :e")
                .param("id", contactId).param("e", office).update() > 0;
    }

    /** Clientes ativos (nao arquivados), opcionalmente so os de uma etiqueta; usado pela recorrencia mensal. */
    List<UUID> activeClientIds(UUID office, String tag) {
        return jdbc.sql("""
                        select c.id from cliente c
                        where c.escritorio_id = :e and c.arquivado_em is null
                          and (cast(:tag as text) is null
                               or exists (select 1 from unnest(c.etiquetas) t where lower(t) = lower(cast(:tag as text))))
                        order by lower(c.nome)""")
                .param("e", office).param("tag", tag, Types.VARCHAR).query(UUID.class).list();
    }

    void clearPrincipal(UUID office, UUID clientId) {
        jdbc.sql("update contato set principal = false where cliente_id = :c and escritorio_id = :e and principal")
                .param("c", clientId).param("e", office).update();
    }

    void setPrincipal(UUID office, UUID clientId, UUID contactId) {
        jdbc.sql("update contato set principal = true where id = :id and cliente_id = :c and escritorio_id = :e")
                .param("id", contactId).param("c", clientId).param("e", office).update();
    }

    boolean deleteContact(UUID office, UUID clientId, UUID id) {
        return jdbc.sql("delete from contato where id = :id and cliente_id = :c and escritorio_id = :e")
                .param("id", id).param("c", clientId).param("e", office).update() > 0;
    }

    Optional<ContactRow> findContactByEmailOrPhone(UUID office, UUID clientId, String email, String phone) {
        return jdbc.sql("""
                        select * from contato where cliente_id = :c and escritorio_id = :e
                          and ((:email is not null and lower(email) = lower(:email))
                               or (:tel is not null and telefone = :tel))
                        order by principal desc limit 1""")
                .param("c", clientId).param("e", office).param("email", email, Types.VARCHAR)
                .param("tel", phone, Types.VARCHAR)
                .query(CONTACT).optional();
    }

    // ------------------------------------------------------------------- apoio

    private static List<String> tags(ResultSet rs, String column) throws SQLException {
        Array array = rs.getArray(column);
        if (array == null) {
            return List.of();
        }
        return Arrays.asList((String[]) array.getArray());
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }
}
