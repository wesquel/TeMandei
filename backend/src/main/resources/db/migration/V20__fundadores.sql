-- Escritorios fundadores: cada codigo de convite vale para UM escritorio, que ganha um teste gratis mais longo (30 dias, em vez de 14).
-- Tabela global (sem RLS): o codigo precisa ser conferido ANTES de o escritorio existir. A coluna nao se chama escritorio_id de proposito:
-- a regra "toda tabela com escritorio_id tem politica de RLS" vale para os dados do escritorio, e aqui o que se guarda e so qual codigo ja foi usado.
CREATE TABLE fundador (
    codigo                  text        PRIMARY KEY,            -- em maiusculas, sem espacos nas pontas
    escritorio_fundador_id  uuid        NOT NULL UNIQUE REFERENCES escritorio (id) ON DELETE CASCADE,
    usado_em                timestamptz NOT NULL DEFAULT now()
);

-- A aplicacao so registra o uso; nunca altera nem apaga (a exclusao do escritorio libera o codigo pela chave estrangeira).
REVOKE UPDATE, DELETE, TRUNCATE ON fundador FROM temandei_app, temandei_system;
