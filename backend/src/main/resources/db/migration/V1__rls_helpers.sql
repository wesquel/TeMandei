-- Funcoes de apoio ao RLS (decisao 3). O interceptor transacional da aplicacao executa, em cada
-- requisicao de usuario:  SET LOCAL app.escritorio_id = '<uuid do escritorio>'
-- As politicas das tabelas (criadas a partir da semana 1.10) usam esta funcao.

CREATE OR REPLACE FUNCTION app_current_escritorio() RETURNS uuid
    LANGUAGE sql STABLE
AS $$
    SELECT nullif(current_setting('app.escritorio_id', true), '')::uuid
$$;

COMMENT ON FUNCTION app_current_escritorio() IS
    'Escritorio da transacao atual. NULL quando o contexto nao foi definido: nesse caso o RLS devolve zero linhas.';
