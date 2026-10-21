package br.com.temandei.templates.internal;

import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Itens prontos para montar modelos: o catalogo global {@code item_base} (somente leitura), os itens que o escritorio guardou
 * ({@code item_proprio}, com RLS) e os que ele ja usou em modelos proprios.
 */
@Repository
class ItemBaseStore {

    record Row(UUID id, String origem, String categoria, String titulo, String instrucao, String porQue, String exemplo, String tipo,
               boolean obrigatorio, boolean sensivel, boolean pedeArquivoSeSim, String opcoesJson, boolean sugerido,
               boolean revisadoPorContador) {
    }

    private final JdbcClient jdbc;

    ItemBaseStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    private static RowMapper<Row> mapper(String origin) {
        return (rs, n) -> new Row(rs.getObject("id", UUID.class), origin, hasColumn(rs, "categoria") ? rs.getString("categoria") : null,
                rs.getString("titulo"), rs.getString("instrucao"), rs.getString("por_que"), rs.getString("exemplo"),
                rs.getString("tipo"), rs.getBoolean("obrigatorio"), rs.getBoolean("sensivel"), rs.getBoolean("pede_arquivo_se_sim"),
                rs.getString("opcoes_nao_se_aplica"), hasColumn(rs, "sugerido") && rs.getBoolean("sugerido"),
                hasColumn(rs, "revisado_por_contador") && rs.getBoolean("revisado_por_contador"));
    }

    private static boolean hasColumn(java.sql.ResultSet rs, String name) throws java.sql.SQLException {
        java.sql.ResultSetMetaData meta = rs.getMetaData();
        for (int i = 1; i <= meta.getColumnCount(); i++) {
            if (meta.getColumnLabel(i).equalsIgnoreCase(name)) {
                return true;
            }
        }
        return false;
    }

    List<Row> base() {
        return jdbc.sql("select * from item_base order by categoria, ordem").query(mapper("BASE")).list();
    }

    List<Row> own(UUID office) {
        return jdbc.sql("select * from item_proprio where escritorio_id = :e order by lower(titulo)").param("e", office)
                .query(mapper("PROPRIO")).list();
    }

    /** O item mais recente de cada titulo ja usado em modelos do escritorio (os da biblioteca nao entram: esses ja estao em item_base). */
    List<Row> used(UUID office) {
        return jdbc.sql("""
                        select distinct on (lower(i.titulo)) i.id, i.titulo, i.instrucao, i.por_que, i.exemplo, i.tipo, i.obrigatorio,
                               i.sensivel, i.pede_arquivo_se_sim, i.opcoes_nao_se_aplica
                        from modelo_item i join modelo m on m.id = i.modelo_id
                        where m.escritorio_id = :e and i.escritorio_id = :e
                        order by lower(i.titulo), m.atualizado_em desc""")
                .param("e", office).query(mapper("USADO")).list();
    }

    boolean ownExists(UUID office, String title) {
        return jdbc.sql("select exists(select 1 from item_proprio where escritorio_id = :e and lower(titulo) = lower(:t))")
                .param("e", office).param("t", title).query(Boolean.class).single();
    }

    void insertOwn(UUID office, UUID id, ItemInput item, String optionsJson) {
        jdbc.sql("""
                        insert into item_proprio (id, escritorio_id, titulo, instrucao, por_que, exemplo, tipo, obrigatorio, sensivel,
                                                  pede_arquivo_se_sim, opcoes_nao_se_aplica)
                        values (:id, :e, :titulo, :instrucao, :porque, :exemplo, :tipo, :obr, :sens, :arq, cast(:opcoes as jsonb))""")
                .param("id", id).param("e", office).param("titulo", item.titulo().trim())
                .param("instrucao", blank(item.instrucao())).param("porque", blank(item.porQue())).param("exemplo", blank(item.exemplo()))
                .param("tipo", item.tipo().name()).param("obr", !Boolean.FALSE.equals(item.obrigatorio()))
                .param("sens", Boolean.TRUE.equals(item.sensivel()))
                .param("arq", item.tipo() == br.com.temandei.templates.TemplateCatalog.ItemType.SIM_NAO && Boolean.TRUE.equals(item.pedeArquivoSeSim()))
                .param("opcoes", optionsJson).update();
    }

    boolean deleteOwn(UUID office, UUID id) {
        return jdbc.sql("delete from item_proprio where id = :id and escritorio_id = :e").param("id", id).param("e", office).update() > 0;
    }

    private static String blank(String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }
}
