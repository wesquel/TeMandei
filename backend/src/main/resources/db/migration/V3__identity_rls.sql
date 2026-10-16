-- Identidade: escritorio, usuario e codigos de recuperacao do 2FA, todos com RLS (decisao 3).
-- O papel da aplicacao nao e dono das tabelas e FORCE ROW LEVEL SECURITY vale ate para o dono.

-- E-mail que esta tentando entrar. Permite localizar a conta antes de saber o escritorio,
-- sem abrir a leitura de nenhuma outra linha.
CREATE OR REPLACE FUNCTION app_login_email() RETURNS text
    LANGUAGE sql STABLE
AS $$
    SELECT nullif(current_setting('app.login_email', true), '')
$$;

CREATE TABLE escritorio (
    id            uuid PRIMARY KEY,
    nome          text        NOT NULL,
    fuso          text        NOT NULL DEFAULT 'America/Sao_Paulo',
    idioma        text        NOT NULL DEFAULT 'pt-BR',
    pais          text        NOT NULL DEFAULT 'BR',
    moeda         text        NOT NULL DEFAULT 'BRL',
    plano         text        NOT NULL DEFAULT 'trial',
    dias_retencao integer     NOT NULL DEFAULT 90 CHECK (dias_retencao BETWEEN 7 AND 3650),
    criado_em     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usuario (
    id                 uuid PRIMARY KEY,
    escritorio_id      uuid        NOT NULL REFERENCES escritorio (id),
    nome               text        NOT NULL,
    email              text        NOT NULL,
    senha_hash         text        NOT NULL,
    papel              text        NOT NULL CHECK (papel IN ('ADMIN', 'COLAB')),
    segredo_2fa        text,                                  -- AES-GCM, base64; nunca em texto puro
    totp_confirmado    boolean     NOT NULL DEFAULT false,
    ultimo_passo_totp  bigint,                                -- impede reutilizar o mesmo codigo
    tentativas_falhas  integer     NOT NULL DEFAULT 0,
    bloqueado_ate      timestamptz,
    ultimo_acesso      timestamptz,
    criado_em          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX usuario_email_uk ON usuario (lower(email));
CREATE INDEX usuario_escritorio_idx ON usuario (escritorio_id);

CREATE TABLE codigo_recuperacao (
    id            uuid PRIMARY KEY,
    usuario_id    uuid        NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
    escritorio_id uuid        NOT NULL,
    codigo_hash   text        NOT NULL,
    usado_em      timestamptz,
    criado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX codigo_recuperacao_usuario_idx ON codigo_recuperacao (usuario_id);

-- RLS
ALTER TABLE escritorio ENABLE ROW LEVEL SECURITY;
ALTER TABLE escritorio FORCE ROW LEVEL SECURITY;
CREATE POLICY escritorio_tenant ON escritorio
    USING (id = app_current_escritorio())
    WITH CHECK (id = app_current_escritorio());

ALTER TABLE usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario FORCE ROW LEVEL SECURITY;
CREATE POLICY usuario_select ON usuario FOR SELECT
    USING (escritorio_id = app_current_escritorio() OR lower(email) = app_login_email());
CREATE POLICY usuario_insert ON usuario FOR INSERT
    WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY usuario_update ON usuario FOR UPDATE
    USING (escritorio_id = app_current_escritorio())
    WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY usuario_delete ON usuario FOR DELETE
    USING (escritorio_id = app_current_escritorio());

ALTER TABLE codigo_recuperacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE codigo_recuperacao FORCE ROW LEVEL SECURITY;
CREATE POLICY codigo_recuperacao_tenant ON codigo_recuperacao
    USING (escritorio_id = app_current_escritorio())
    WITH CHECK (escritorio_id = app_current_escritorio());
