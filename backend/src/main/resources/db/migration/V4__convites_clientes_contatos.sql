-- Convites de usuarios, clientes do escritorio e seus contatos. Todos com RLS forcado (decisao 3).

-- Hash de token (convite ou link) que a transacao esta procurando. Permite achar a linha pelo token antes de
-- saber o escritorio; depois a aplicacao abre uma transacao no escritorio encontrado.
CREATE OR REPLACE FUNCTION app_lookup_hash() RETURNS text
    LANGUAGE sql STABLE
AS $$
    SELECT nullif(current_setting('app.lookup_hash', true), '')
$$;

-- ------------------------------------------------------------------ convite
CREATE TABLE convite (
    id            uuid PRIMARY KEY,
    escritorio_id uuid        NOT NULL REFERENCES escritorio (id),
    email         text        NOT NULL,
    papel         text        NOT NULL CHECK (papel IN ('ADMIN', 'COLAB')),
    token_hash    text        NOT NULL UNIQUE,            -- SHA-256 do token; o token em si nunca e guardado
    expira_em     timestamptz NOT NULL,
    aceito_em     timestamptz,
    revogado_em   timestamptz,
    criado_por    uuid        NOT NULL REFERENCES usuario (id),
    criado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX convite_escritorio_idx ON convite (escritorio_id, criado_em DESC);

ALTER TABLE convite ENABLE ROW LEVEL SECURITY;
ALTER TABLE convite FORCE ROW LEVEL SECURITY;
CREATE POLICY convite_select ON convite FOR SELECT
    USING (escritorio_id = app_current_escritorio() OR token_hash = app_lookup_hash());
CREATE POLICY convite_insert ON convite FOR INSERT
    WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY convite_update ON convite FOR UPDATE
    USING (escritorio_id = app_current_escritorio())
    WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY convite_delete ON convite FOR DELETE
    USING (escritorio_id = app_current_escritorio());

-- ------------------------------------------------------------------ cliente
CREATE TABLE cliente (
    id             uuid PRIMARY KEY,
    escritorio_id  uuid        NOT NULL REFERENCES escritorio (id),
    nome           text        NOT NULL,
    etiquetas      text[]      NOT NULL DEFAULT '{}',
    arquivado_em   timestamptz,
    criado_em      timestamptz NOT NULL DEFAULT now(),
    atualizado_em  timestamptz NOT NULL DEFAULT now()
);
-- Um nome so pode aparecer uma vez entre os clientes ativos do escritorio (a importacao depende disso).
CREATE UNIQUE INDEX cliente_nome_ativo_uk ON cliente (escritorio_id, lower(nome)) WHERE arquivado_em IS NULL;
CREATE INDEX cliente_escritorio_idx ON cliente (escritorio_id, arquivado_em);

CREATE TABLE contato (
    id                 uuid PRIMARY KEY,
    escritorio_id      uuid        NOT NULL REFERENCES escritorio (id),
    cliente_id         uuid        NOT NULL REFERENCES cliente (id) ON DELETE CASCADE,
    nome               text        NOT NULL,
    email              text,
    telefone           text,                                   -- E.164, ex.: +5511912345678
    canal_preferido    text        NOT NULL DEFAULT 'EMAIL' CHECK (canal_preferido IN ('EMAIL', 'WHATSAPP')),
    principal          boolean     NOT NULL DEFAULT false,
    recusou_mensagens  boolean     NOT NULL DEFAULT false,
    criado_em          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT contato_tem_canal CHECK (email IS NOT NULL OR telefone IS NOT NULL)
);
CREATE UNIQUE INDEX contato_principal_uk ON contato (cliente_id) WHERE principal;
CREATE INDEX contato_cliente_idx ON contato (cliente_id);

ALTER TABLE cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente FORCE ROW LEVEL SECURITY;
CREATE POLICY cliente_tenant ON cliente
    USING (escritorio_id = app_current_escritorio())
    WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE contato ENABLE ROW LEVEL SECURITY;
ALTER TABLE contato FORCE ROW LEVEL SECURITY;
CREATE POLICY contato_tenant ON contato
    USING (escritorio_id = app_current_escritorio())
    WITH CHECK (escritorio_id = app_current_escritorio());
