-- Semana 7: planos, assinatura, eventos do gateway de pagamento, avisos de uso e o estado do FakeGateway (simulador).

-- --------------------------------------------------------------------------------------------- planos
-- Limites por plano em tabela (nao no codigo). Valores provisorios de partida: ajustar com os pilotos.
CREATE TABLE plano (
    codigo            text PRIMARY KEY,
    nome              text    NOT NULL,
    preco_centavos    integer NOT NULL CHECK (preco_centavos >= 0),
    clientes_ativos   integer NOT NULL CHECK (clientes_ativos > 0),     -- clientes ativos no mes (ADR 0005)
    usuarios          integer NOT NULL CHECK (usuarios > 0),
    armazenamento_mb  integer NOT NULL CHECK (armazenamento_mb > 0),
    ordem             integer NOT NULL
);
INSERT INTO plano (codigo, nome, preco_centavos, clientes_ativos, usuarios, armazenamento_mb, ordem) VALUES
 ('ESSENCIAL',    'Essencial',    4900,  50,  2,  5120, 1),
 ('PROFISSIONAL', 'Profissional', 9900, 150,  5, 20480, 2),
 ('ESCRITORIO',   'Escritório',  19900, 400, 15, 61440, 3);

-- ---------------------------------------------------------------------------------------- assinatura
CREATE TABLE assinatura (
    id                    uuid PRIMARY KEY,
    escritorio_id         uuid        NOT NULL UNIQUE REFERENCES escritorio (id),
    plano_codigo          text        NOT NULL REFERENCES plano (codigo),
    status                text        NOT NULL CHECK (status IN ('TRIAL', 'ATIVA', 'ATRASADA', 'CANCELADA')),
    gateway_assinatura_id text UNIQUE,                     -- nulo ate o gateway confirmar a criacao
    gateway_cliente_id    text,
    trial_ate             timestamptz,
    proximo_vencimento    timestamptz,
    estado_ocorrido_em    timestamptz,                     -- quando ocorreu o evento que definiu o estado atual (ordena eventos fora de ordem)
    estado_evento         text,                            -- tipo desse evento (desempata instantes iguais)
    ultima_sincronizacao  timestamptz,                     -- ultima vez que o job de reconciliacao conferiu com o gateway
    criado_em             timestamptz NOT NULL DEFAULT now(),
    atualizado_em         timestamptz NOT NULL DEFAULT now(),
    cancelada_em          timestamptz
);

-- O que aconteceu com a assinatura, para o escritorio ver (nada de dado de cartao: o gateway guarda).
CREATE TABLE assinatura_evento (
    id             uuid PRIMARY KEY,
    escritorio_id  uuid        NOT NULL REFERENCES escritorio (id),
    assinatura_id  uuid        NOT NULL REFERENCES assinatura (id) ON DELETE CASCADE,
    tipo           text        NOT NULL,
    ocorrido_em    timestamptz NOT NULL,
    resultado      text        NOT NULL,                   -- ex.: ATIVA, ATRASADA, IGNORADO_FORA_DE_ORDEM, NOTA_EMITIDA
    criado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assinatura_evento_idx ON assinatura_evento (assinatura_id, ocorrido_em DESC);

-- Avisos de uso ja enviados (80% e 100%), um por recurso, nivel e mes.
CREATE TABLE uso_aviso (
    escritorio_id  uuid    NOT NULL REFERENCES escritorio (id),
    competencia    char(7) NOT NULL,
    recurso        text    NOT NULL CHECK (recurso IN ('CLIENTES', 'USUARIOS', 'ARMAZENAMENTO')),
    nivel          integer NOT NULL CHECK (nivel IN (80, 100)),
    enviado_em     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (escritorio_id, competencia, recurso, nivel)
);

-- Dados que ja existem (desenvolvimento). O dono do schema esta sujeito ao RLS forcado e nao tem escritorio no contexto, entao
-- as tabelas sao liberadas so durante este trecho (a migracao roda sozinha, dentro de uma transacao).
ALTER TABLE escritorio NO FORCE ROW LEVEL SECURITY;
ALTER TABLE solicitacao NO FORCE ROW LEVEL SECURITY;
ALTER TABLE assinatura NO FORCE ROW LEVEL SECURITY;

-- Cada escritorio ganha um trial de 14 dias; o job cria a assinatura no gateway.
INSERT INTO assinatura (id, escritorio_id, plano_codigo, status, trial_ate, estado_ocorrido_em)
SELECT gen_random_uuid(), e.id, 'ESSENCIAL', 'TRIAL', now() + interval '14 days', now() FROM escritorio e;

-- Repara a data de exclusao dos arquivos que a V12 nao alcancou pelo mesmo motivo.
UPDATE solicitacao s
SET apagar_em = coalesce(s.concluida_em, s.prazo::timestamptz) + e.dias_retencao * interval '1 day'
FROM escritorio e
WHERE e.id = s.escritorio_id AND s.apagar_em IS NULL;

ALTER TABLE escritorio FORCE ROW LEVEL SECURITY;
ALTER TABLE solicitacao FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------- eventos recebidos do gateway
-- Caixa de entrada dos webhooks: grava, responde 200 e processa depois. A chave e o id do evento (idempotencia).
-- Nao tem escritorio_id: so o papel de sistema enxerga (webhooks e jobs atravessam escritorios).
CREATE TABLE evento_gateway (
    evento_id              text PRIMARY KEY,
    tipo                   text        NOT NULL,
    gateway_assinatura_id  text,
    ocorrido_em            timestamptz NOT NULL,
    corpo                  text        NOT NULL,
    status                 text        NOT NULL DEFAULT 'RECEBIDO' CHECK (status IN ('RECEBIDO', 'PROCESSADO', 'IGNORADO', 'ERRO')),
    erro                   text,
    tentativas             integer     NOT NULL DEFAULT 0,
    recebido_em            timestamptz NOT NULL DEFAULT now(),
    processado_em          timestamptz,
    repeticoes             integer     NOT NULL DEFAULT 0     -- quantas vezes o gateway reenviou o mesmo evento
);
CREATE INDEX evento_gateway_fila_idx ON evento_gateway (ocorrido_em, recebido_em) WHERE status = 'RECEBIDO';
CREATE INDEX evento_gateway_assinatura_idx ON evento_gateway (gateway_assinatura_id);
REVOKE ALL ON evento_gateway FROM temandei_app;

-- ----------------------------------------------------------------------------------- FakeGateway (simulador)
-- Estado do "gateway externo" de mentira. Fica fora do alcance da aplicacao comum: so o papel de sistema usa.
CREATE TABLE fake_assinatura (
    id                  text PRIMARY KEY,
    cliente_id          text        NOT NULL,
    cliente_nome        text        NOT NULL,
    cliente_email       text        NOT NULL,
    plano_codigo        text        NOT NULL,
    estado              text        NOT NULL CHECK (estado IN ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED')),
    trial_ate           timestamptz,
    proximo_vencimento  timestamptz,
    criado_em           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fake_entrega (
    id              bigserial PRIMARY KEY,
    evento_id       text        NOT NULL UNIQUE,
    tipo            text        NOT NULL,
    assinatura_id   text        NOT NULL,
    ocorrido_em     timestamptz NOT NULL,
    corpo           text        NOT NULL,
    status          text        NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE', 'ENTREGUE')),
    entregas        integer     NOT NULL DEFAULT 0,
    criado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fake_entrega_fila_idx ON fake_entrega (id) WHERE status = 'PENDENTE';

CREATE TABLE fake_config (
    id                 integer PRIMARY KEY CHECK (id = 1),
    duplicar_proximo   boolean NOT NULL DEFAULT false,     -- entrega o proximo evento duas vezes ("pelo menos uma vez")
    embaralhar         boolean NOT NULL DEFAULT false,     -- entrega a fila pendente do mais novo para o mais antigo
    falhar_proximos    integer NOT NULL DEFAULT 0,         -- as proximas N entregas "falham" (a aplicacao nao responde 2xx)
    falhas_seguidas    integer NOT NULL DEFAULT 0,
    fila_pausada       boolean NOT NULL DEFAULT false      -- depois de falhas seguidas o gateway real pausa a fila
);
INSERT INTO fake_config (id) VALUES (1);

REVOKE ALL ON fake_assinatura, fake_entrega, fake_config FROM temandei_app;
REVOKE ALL ON SEQUENCE fake_entrega_id_seq FROM temandei_app;

-- ----------------------------------------------------------------------------------------------- RLS
ALTER TABLE assinatura ENABLE ROW LEVEL SECURITY;
ALTER TABLE assinatura FORCE ROW LEVEL SECURITY;
CREATE POLICY assinatura_tenant ON assinatura
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE assinatura_evento ENABLE ROW LEVEL SECURITY;
ALTER TABLE assinatura_evento FORCE ROW LEVEL SECURITY;
CREATE POLICY assinatura_evento_tenant ON assinatura_evento
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE uso_aviso ENABLE ROW LEVEL SECURITY;
ALTER TABLE uso_aviso FORCE ROW LEVEL SECURITY;
CREATE POLICY uso_aviso_tenant ON uso_aviso
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

-- A exclusao total (V12) tambem leva a assinatura e seus registros.
CREATE OR REPLACE FUNCTION excluir_escritorio_definitivo(alvo uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM set_config('app.escritorio_id', alvo::text, true);
    DELETE FROM evento WHERE escritorio_id = alvo;
    DELETE FROM notificacao_envio WHERE escritorio_id = alvo;
    DELETE FROM recorrencia_execucao WHERE escritorio_id = alvo;
    DELETE FROM recorrencia WHERE escritorio_id = alvo;
    DELETE FROM solicitacao WHERE escritorio_id = alvo;
    DELETE FROM cliente_ativo_mes WHERE escritorio_id = alvo;
    DELETE FROM cliente WHERE escritorio_id = alvo;
    DELETE FROM modelo_item WHERE escritorio_id = alvo;
    DELETE FROM modelo WHERE escritorio_id = alvo;
    DELETE FROM convite WHERE escritorio_id = alvo;
    DELETE FROM codigo_recuperacao WHERE escritorio_id = alvo;
    DELETE FROM uso_aviso WHERE escritorio_id = alvo;
    DELETE FROM assinatura_evento WHERE escritorio_id = alvo;
    DELETE FROM assinatura WHERE escritorio_id = alvo;
    DELETE FROM usuario WHERE escritorio_id = alvo;
    DELETE FROM escritorio WHERE id = alvo;
    PERFORM set_config('app.escritorio_id', '', true);
END
$$;
