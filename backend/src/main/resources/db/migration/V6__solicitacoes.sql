-- Solicitacoes de documentos, itens, links de acesso do cliente final, arquivos enviados, trilha de eventos
-- (somente insercao) e o registro de cliente ativo no mes. Tudo com RLS forcado (decisao 3).

CREATE TABLE solicitacao (
    id                   uuid PRIMARY KEY,
    escritorio_id        uuid        NOT NULL REFERENCES escritorio (id),
    cliente_id           uuid        NOT NULL REFERENCES cliente (id),
    contato_id           uuid        REFERENCES contato (id) ON DELETE SET NULL,
    modelo_id            uuid        REFERENCES modelo (id) ON DELETE SET NULL,
    titulo               text        NOT NULL,
    cliente_nome         text        NOT NULL,               -- copia do nome na criacao: o historico nao muda se o cliente for renomeado
    contato_nome         text        NOT NULL,
    prazo                date        NOT NULL,
    status               text        NOT NULL DEFAULT 'ABERTA' CHECK (status IN ('ABERTA', 'PARCIAL', 'COMPLETA', 'CONCLUIDA')),
    sequencia_lembretes  jsonb       NOT NULL,               -- copia da sequencia do modelo; os lembretes (semana 5) leem daqui
    criado_por           uuid        REFERENCES usuario (id),
    criado_em            timestamptz NOT NULL DEFAULT now(),
    atualizado_em        timestamptz NOT NULL DEFAULT now(),
    completa_em          timestamptz,
    concluida_em         timestamptz,
    apagar_em            timestamptz                          -- retencao (semana 6)
);
CREATE INDEX solicitacao_escritorio_idx ON solicitacao (escritorio_id, criado_em DESC);
CREATE INDEX solicitacao_cliente_idx ON solicitacao (cliente_id);

CREATE TABLE solicitacao_item (
    id                    uuid PRIMARY KEY,
    escritorio_id         uuid    NOT NULL REFERENCES escritorio (id),
    solicitacao_id        uuid    NOT NULL REFERENCES solicitacao (id) ON DELETE CASCADE,
    ordem                 integer NOT NULL,
    titulo                text    NOT NULL,
    instrucao             text,
    tipo                  text    NOT NULL CHECK (tipo IN ('ARQUIVO', 'TEXTO', 'VALOR', 'DATA', 'SIM_NAO')),
    obrigatorio           boolean NOT NULL,
    sensivel              boolean NOT NULL,
    pede_arquivo_se_sim   boolean NOT NULL,
    status                text    NOT NULL DEFAULT 'PENDENTE'
        CHECK (status IN ('PENDENTE', 'ENVIADO', 'ACEITO', 'CORRECAO_PEDIDA', 'NAO_SE_APLICA')),
    resposta_texto        text,
    resposta_valor        numeric(14, 2),
    resposta_data         date,
    resposta_sim_nao      boolean,
    motivo_nao_se_aplica  text,
    motivo_correcao       text,
    atualizado_em         timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT solicitacao_item_ordem_uk UNIQUE (solicitacao_id, ordem)
);
CREATE INDEX solicitacao_item_solicitacao_idx ON solicitacao_item (solicitacao_id, ordem);

CREATE TABLE link_acesso (
    id              uuid PRIMARY KEY,
    escritorio_id   uuid        NOT NULL REFERENCES escritorio (id),
    solicitacao_id  uuid        NOT NULL REFERENCES solicitacao (id) ON DELETE CASCADE,
    token_hash      text        NOT NULL UNIQUE,              -- SHA-256 do token; o token em si nunca e guardado
    expira_em       timestamptz NOT NULL,                     -- prazo + 30 dias
    revogado_em     timestamptz,
    criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX link_acesso_solicitacao_idx ON link_acesso (solicitacao_id);

CREATE TABLE arquivo (
    id               uuid PRIMARY KEY,
    escritorio_id    uuid        NOT NULL REFERENCES escritorio (id),
    solicitacao_id   uuid        NOT NULL REFERENCES solicitacao (id) ON DELETE CASCADE,
    item_id          uuid        NOT NULL REFERENCES solicitacao_item (id) ON DELETE CASCADE,
    chave            text        NOT NULL UNIQUE,             -- chave aleatoria no armazenamento: nunca contem dados do cliente
    nome_original    text        NOT NULL,
    tipo             text        NOT NULL,
    tamanho          bigint      NOT NULL CHECK (tamanho > 0),
    sha256           text,
    status           text        NOT NULL DEFAULT 'ENVIANDO' CHECK (status IN ('ENVIANDO', 'CONCLUIDO', 'REJEITADO', 'REMOVIDO')),
    status_av        text        NOT NULL DEFAULT 'NOT_SCANNED',
    motivo_rejeicao  text,
    criado_em        timestamptz NOT NULL DEFAULT now(),
    concluido_em     timestamptz,
    apagado_em       timestamptz
);
CREATE INDEX arquivo_item_idx ON arquivo (item_id);
CREATE INDEX arquivo_solicitacao_idx ON arquivo (solicitacao_id);

-- Trilha de auditoria: so insercao. Nem o papel da aplicacao nem o de sistema podem alterar ou apagar.
CREATE TABLE evento (
    id              uuid PRIMARY KEY,
    escritorio_id   uuid        NOT NULL REFERENCES escritorio (id),
    solicitacao_id  uuid,
    tipo            text        NOT NULL,
    ator            text        NOT NULL,                     -- USUARIO:<id>, CLIENTE ou SISTEMA
    ip              text,
    detalhes        jsonb,
    criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX evento_solicitacao_idx ON evento (solicitacao_id, criado_em);

-- Cliente ativo no mes (decisao 5): um registro por (escritorio, mes, cliente), gravado ao criar uma solicitacao.
CREATE TABLE cliente_ativo_mes (
    escritorio_id  uuid        NOT NULL REFERENCES escritorio (id),
    competencia    char(7)     NOT NULL CHECK (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    cliente_id     uuid        NOT NULL REFERENCES cliente (id),
    registrado_em  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (escritorio_id, competencia, cliente_id)
);

-- ------------------------------------------------------------------------ RLS
ALTER TABLE solicitacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE solicitacao FORCE ROW LEVEL SECURITY;
CREATE POLICY solicitacao_tenant ON solicitacao
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE solicitacao_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE solicitacao_item FORCE ROW LEVEL SECURITY;
CREATE POLICY solicitacao_item_tenant ON solicitacao_item
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE link_acesso ENABLE ROW LEVEL SECURITY;
ALTER TABLE link_acesso FORCE ROW LEVEL SECURITY;
CREATE POLICY link_acesso_select ON link_acesso FOR SELECT
    USING (escritorio_id = app_current_escritorio() OR token_hash = app_lookup_hash());
CREATE POLICY link_acesso_insert ON link_acesso FOR INSERT WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY link_acesso_update ON link_acesso FOR UPDATE
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY link_acesso_delete ON link_acesso FOR DELETE USING (escritorio_id = app_current_escritorio());

ALTER TABLE arquivo ENABLE ROW LEVEL SECURITY;
ALTER TABLE arquivo FORCE ROW LEVEL SECURITY;
CREATE POLICY arquivo_tenant ON arquivo
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE evento ENABLE ROW LEVEL SECURITY;
ALTER TABLE evento FORCE ROW LEVEL SECURITY;
CREATE POLICY evento_select ON evento FOR SELECT USING (escritorio_id = app_current_escritorio());
CREATE POLICY evento_insert ON evento FOR INSERT WITH CHECK (escritorio_id = app_current_escritorio());
REVOKE UPDATE, DELETE, TRUNCATE ON evento FROM temandei_app, temandei_system;

ALTER TABLE cliente_ativo_mes ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente_ativo_mes FORCE ROW LEVEL SECURITY;
CREATE POLICY cliente_ativo_mes_tenant ON cliente_ativo_mes
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());
