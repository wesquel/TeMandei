package br.com.temandei.templates.internal;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.sql.Types;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.templates.TemplateCatalog.ItemType;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Acesso a {@code modelo}, {@code modelo_item}. Modelos com escritorio_id nulo sao a biblioteca global. */
@Repository
class TemplateStore {

    record ModelRow(UUID id, UUID escritorioId, String nome, String descricao, String categoria, int prazoPadraoDias,
                    String sequenciaJson, boolean revisadoPorContador, UUID origemId, Instant arquivadoEm,
                    int totalItens) {

        boolean global() {
            return escritorioId == null;
        }
    }

    record ItemRow(UUID id, int ordem, String titulo, String instrucao, String porQue, String exemplo,
                   String opcoesJson, ItemType tipo, boolean obrigatorio, boolean sensivel, boolean pedeArquivoSeSim) {
    }

    private static final RowMapper<ModelRow> MODEL = (rs, n) -> new ModelRow(
            rs.getObject("id", UUID.class), rs.getObject("escritorio_id", UUID.class), rs.getString("nome"),
            rs.getString("descricao"), rs.getString("categoria"), rs.getInt("prazo_padrao_dias"),
            rs.getString("sequencia_lembretes"), rs.getBoolean("revisado_por_contador"),
            rs.getObject("origem_id", UUID.class), instant(rs.getObject("arquivado_em", OffsetDateTime.class)),
            rs.getInt("total_itens"));

    private static final RowMapper<ItemRow> ITEM = (rs, n) -> new ItemRow(
            rs.getObject("id", UUID.class), rs.getInt("ordem"), rs.getString("titulo"), rs.getString("instrucao"),
            rs.getString("por_que"), rs.getString("exemplo"), rs.getString("opcoes_nao_se_aplica"),
            ItemType.valueOf(rs.getString("tipo")), rs.getBoolean("obrigatorio"), rs.getBoolean("sensivel"),
            rs.getBoolean("pede_arquivo_se_sim"));

    private static final String SELECT = """
            select m.*, (select count(*) from modelo_item i where i.modelo_id = m.id) as total_itens from modelo m""";

    private final JdbcClient jdbc;

    TemplateStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Modelo do proprio escritorio ou da biblioteca. */
    Optional<ModelRow> find(UUID office, UUID id) {
        return jdbc.sql(SELECT + " where m.id = :id and (m.escritorio_id = :e or m.escritorio_id is null)")
                .param("id", id).param("e", office).query(MODEL).optional();
    }

    List<ModelRow> listOwn(UUID office, boolean includeArchived) {
        return jdbc.sql(SELECT + " where m.escritorio_id = :e"
                        + (includeArchived ? "" : " and m.arquivado_em is null") + " order by lower(m.nome)")
                .param("e", office).query(MODEL).list();
    }

    List<ModelRow> listLibrary() {
        return jdbc.sql(SELECT + " where m.escritorio_id is null order by m.nome").query(MODEL).list();
    }

    void insert(UUID office, UUID id, String nome, String descricao, String categoria, int prazo, String sequenciaJson,
                boolean revisado, UUID origemId) {
        jdbc.sql("""
                        insert into modelo (id, escritorio_id, nome, descricao, categoria, prazo_padrao_dias,
                                            sequencia_lembretes, revisado_por_contador, origem_id)
                        values (:id, :e, :nome, :descricao, :categoria, :prazo, cast(:seq as jsonb), :revisado, :origem)""")
                .param("id", id).param("e", office).param("nome", nome).param("descricao", descricao, Types.VARCHAR)
                .param("categoria", categoria).param("prazo", prazo).param("seq", sequenciaJson)
                .param("revisado", revisado).param("origem", origemId, Types.OTHER)
                .update();
    }

    boolean update(UUID office, UUID id, String nome, String descricao, String categoria, int prazo,
                   String sequenciaJson, boolean revisado) {
        return jdbc.sql("""
                        update modelo set nome = :nome, descricao = :descricao, categoria = :categoria,
                               prazo_padrao_dias = :prazo, sequencia_lembretes = cast(:seq as jsonb),
                               revisado_por_contador = :revisado, atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("nome", nome).param("descricao", descricao, Types.VARCHAR).param("categoria", categoria)
                .param("prazo", prazo).param("seq", sequenciaJson).param("revisado", revisado)
                .param("id", id).param("e", office)
                .update() > 0;
    }

    boolean setArchived(UUID office, UUID id, Instant when) {
        return jdbc.sql("update modelo set arquivado_em = :quando, atualizado_em = now() where id = :id and escritorio_id = :e")
                .param("quando", when == null ? null : OffsetDateTime.ofInstant(when, ZoneOffset.UTC),
                        Types.TIMESTAMP_WITH_TIMEZONE)
                .param("id", id).param("e", office).update() > 0;
    }

    // ------------------------------------------------------------------- itens

    List<ItemRow> items(UUID modelId) {
        return jdbc.sql("select * from modelo_item where modelo_id = :m order by ordem")
                .param("m", modelId).query(ITEM).list();
    }

    void deleteItems(UUID office, UUID modelId) {
        jdbc.sql("delete from modelo_item where modelo_id = :m and escritorio_id = :e")
                .param("m", modelId).param("e", office).update();
    }

    void insertItem(UUID office, UUID modelId, int ordem, ItemInput item, String optionsJson) {
        jdbc.sql("""
                        insert into modelo_item (id, escritorio_id, modelo_id, ordem, titulo, instrucao, por_que, exemplo,
                                                 opcoes_nao_se_aplica, tipo, obrigatorio, sensivel, pede_arquivo_se_sim)
                        values (:id, :e, :m, :ordem, :titulo, :instrucao, :porQue, :exemplo, cast(:opcoes as jsonb), :tipo,
                                :obrigatorio, :sensivel, :pede)""")
                .param("id", UUID.randomUUID()).param("e", office).param("m", modelId).param("ordem", ordem)
                .param("titulo", item.titulo().trim()).param("instrucao", blankToNull(item.instrucao()), Types.VARCHAR)
                .param("porQue", blankToNull(item.porQue()), Types.VARCHAR)
                .param("exemplo", blankToNull(item.exemplo()), Types.VARCHAR).param("opcoes", optionsJson)
                .param("tipo", item.tipo().name()).param("obrigatorio", !Boolean.FALSE.equals(item.obrigatorio()))
                .param("sensivel", Boolean.TRUE.equals(item.sensivel()))
                .param("pede", Boolean.TRUE.equals(item.pedeArquivoSeSim()))
                .update();
    }

    /** Copia os itens de um modelo (do escritorio ou da biblioteca) para outro do escritorio. */
    void copyItems(UUID office, UUID fromModel, UUID toModel) {
        jdbc.sql("""
                        insert into modelo_item (id, escritorio_id, modelo_id, ordem, titulo, instrucao, por_que, exemplo,
                                                 opcoes_nao_se_aplica, tipo, obrigatorio, sensivel, pede_arquivo_se_sim)
                        select gen_random_uuid(), :e, :to, ordem, titulo, instrucao, por_que, exemplo,
                               opcoes_nao_se_aplica, tipo, obrigatorio, sensivel, pede_arquivo_se_sim
                        from modelo_item where modelo_id = :from""")
                .param("e", office).param("to", toModel).param("from", fromModel).update();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }
}
