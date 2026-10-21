-- Lista de espera da landing page: quem quer conhecer o produto. Nao pertence a nenhum escritorio (sem RLS) e a
-- aplicacao so consegue INSERIR; quem le e o papel de sistema (painel do operador).

CREATE TABLE lista_espera (
    id              uuid PRIMARY KEY,
    nome            text        NOT NULL,
    email           text        NOT NULL,
    whatsapp        text,
    tamanho_equipe  text        NOT NULL,
    faixa_clientes  text        NOT NULL,
    como_cobra      text[]      NOT NULL DEFAULT '{}',
    ferramenta      text,
    origem          text,
    consentimento_em timestamptz NOT NULL,
    criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX lista_espera_email_uk ON lista_espera (lower(email));

REVOKE SELECT, UPDATE, DELETE, TRUNCATE ON lista_espera FROM temandei_app;
