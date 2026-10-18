-- Semana 5: lembretes automaticos, envios de e-mail, feriados, recorrencia mensal e travas do agendador.

-- ---------------------------------------------------------------------------------- feriados
-- Dado de referencia, igual para todos os escritorios (sem RLS): os lembretes so saem em dia util.
-- Feriados estaduais e municipais ficam para depois; o carnaval entra porque quase nenhum escritorio abre.
CREATE TABLE feriado (
    data  date PRIMARY KEY,
    nome  text NOT NULL
);
INSERT INTO feriado (data, nome) VALUES
 ('2026-01-01', 'Confraternização Universal'),
 ('2026-02-16', 'Carnaval'),
 ('2026-02-17', 'Carnaval'),
 ('2026-04-03', 'Sexta-feira Santa'),
 ('2026-04-21', 'Tiradentes'),
 ('2026-05-01', 'Dia do Trabalho'),
 ('2026-06-04', 'Corpus Christi'),
 ('2026-09-07', 'Independência do Brasil'),
 ('2026-10-12', 'Nossa Senhora Aparecida'),
 ('2026-11-02', 'Finados'),
 ('2026-11-15', 'Proclamação da República'),
 ('2026-11-20', 'Consciência Negra'),
 ('2026-12-25', 'Natal'),
 ('2027-01-01', 'Confraternização Universal'),
 ('2027-02-08', 'Carnaval'),
 ('2027-02-09', 'Carnaval'),
 ('2027-03-26', 'Sexta-feira Santa'),
 ('2027-04-21', 'Tiradentes'),
 ('2027-05-01', 'Dia do Trabalho'),
 ('2027-05-27', 'Corpus Christi'),
 ('2027-09-07', 'Independência do Brasil'),
 ('2027-10-12', 'Nossa Senhora Aparecida'),
 ('2027-11-02', 'Finados'),
 ('2027-11-15', 'Proclamação da República'),
 ('2027-11-20', 'Consciência Negra'),
 ('2027-12-25', 'Natal');

-- ----------------------------------------------------------------------- preferencias e remetente
-- Remetente por escritorio: o endereco de envio e sempre o da plataforma (dominio verificado); o escritorio escolhe o
-- nome que aparece e para onde vao as respostas. Sem valor, vale o nome do escritorio e o e-mail de quem criou a solicitacao.
ALTER TABLE escritorio
    ADD COLUMN remetente_nome text,
    ADD COLUMN responder_para text;

ALTER TABLE usuario
    ADD COLUMN avisar_conclusao boolean NOT NULL DEFAULT true,   -- e-mail na hora em que um cliente termina
    ADD COLUMN resumo_diario    boolean NOT NULL DEFAULT true;   -- resumo das 8h

-- Contato com e-mail que devolveu (bounce permanente): os lembretes param ate o escritorio corrigir o endereco.
ALTER TABLE contato
    ADD COLUMN email_invalido_em     timestamptz,
    ADD COLUMN email_invalido_motivo text;

-- Lembretes podem ser pausados por solicitacao (cliente avisou que manda depois, por exemplo).
ALTER TABLE solicitacao
    ADD COLUMN lembretes_pausados boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------------- lembretes
-- Um por passo da sequencia do modelo, gerado quando a solicitacao nasce. O job reavalia tudo na hora de enviar.
CREATE TABLE lembrete (
    id               uuid PRIMARY KEY,
    escritorio_id    uuid        NOT NULL REFERENCES escritorio (id),
    solicitacao_id   uuid        NOT NULL REFERENCES solicitacao (id) ON DELETE CASCADE,
    ordem            integer     NOT NULL,
    referencia       text        NOT NULL CHECK (referencia IN ('INICIO', 'PRAZO')),
    dias             integer     NOT NULL,
    alerta_contador  boolean     NOT NULL DEFAULT false,
    programado_para  timestamptz NOT NULL,
    status           text        NOT NULL DEFAULT 'PENDENTE'
        CHECK (status IN ('PENDENTE', 'ENVIADO', 'CANCELADO', 'PULADO', 'FALHOU')),
    motivo           text,                                   -- por que foi cancelado, pulado ou falhou
    tentativas       integer     NOT NULL DEFAULT 0,
    enviado_em       timestamptz,
    atualizado_em    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT lembrete_ordem_uk UNIQUE (solicitacao_id, ordem)
);
CREATE INDEX lembrete_pendente_idx ON lembrete (programado_para) WHERE status = 'PENDENTE';
CREATE INDEX lembrete_solicitacao_idx ON lembrete (solicitacao_id, ordem);

-- ------------------------------------------------------------------------------- envios de e-mail
-- Registro de tudo o que a plataforma manda por conta propria. Tambem e a fila: o que nasce PENDENTE e enviado pelo job
-- (aviso de conclusao e resumo diario), e o que ja foi enviado guarda o id do provedor para casar com bounce e reclamacao.
CREATE TABLE notificacao_envio (
    id                   uuid PRIMARY KEY,
    escritorio_id        uuid        NOT NULL REFERENCES escritorio (id),
    solicitacao_id       uuid        REFERENCES solicitacao (id) ON DELETE SET NULL,
    lembrete_id          uuid        REFERENCES lembrete (id) ON DELETE SET NULL,
    tipo                 text        NOT NULL
        CHECK (tipo IN ('LEMBRETE', 'AVISO_MANUAL', 'CLIENTE_COMPLETOU', 'RESUMO_DIARIO', 'ALERTA_CONTADOR')),
    canal                text        NOT NULL DEFAULT 'EMAIL',
    contato_id           uuid        REFERENCES contato (id) ON DELETE SET NULL,
    usuario_id           uuid        REFERENCES usuario (id) ON DELETE SET NULL,
    destinatario         text,
    dia                  date,                                -- resumo diario: um por usuario por dia
    status               text        NOT NULL DEFAULT 'PENDENTE'
        CHECK (status IN ('PENDENTE', 'ENVIADO', 'FALHOU', 'IGNORADO')),
    provider_message_id  text,
    erro                 text,
    criado_em            timestamptz NOT NULL DEFAULT now(),
    enviado_em           timestamptz
);
CREATE INDEX notificacao_envio_fila_idx ON notificacao_envio (criado_em) WHERE status = 'PENDENTE';
CREATE INDEX notificacao_envio_contato_idx ON notificacao_envio (contato_id, enviado_em) WHERE status = 'ENVIADO';
CREATE INDEX notificacao_envio_mensagem_idx ON notificacao_envio (provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE UNIQUE INDEX notificacao_resumo_uk ON notificacao_envio (usuario_id, dia) WHERE tipo = 'RESUMO_DIARIO';

-- --------------------------------------------------------------------------------- recorrencia
-- Uma execucao por (recorrencia, competencia, cliente): o job diario pode rodar quantas vezes quiser sem duplicar.
ALTER TABLE recorrencia
    ADD COLUMN nome text,
    ADD COLUMN ultima_competencia char(7);    -- ultimo mes que o job fechou; evita varrer a recorrencia a cada ciclo

CREATE TABLE recorrencia_execucao (
    recorrencia_id  uuid        NOT NULL REFERENCES recorrencia (id) ON DELETE CASCADE,
    escritorio_id   uuid        NOT NULL REFERENCES escritorio (id),
    competencia     char(7)     NOT NULL CHECK (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    cliente_id      uuid        NOT NULL REFERENCES cliente (id) ON DELETE CASCADE,
    solicitacao_id  uuid        REFERENCES solicitacao (id) ON DELETE SET NULL,
    motivo          text,                                   -- preenchido quando o cliente foi pulado (sem contato, arquivado...)
    criado_em       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (recorrencia_id, competencia, cliente_id)
);

-- --------------------------------------------------------------------------- travas do agendador
-- Tabela do ShedLock: garante que so uma instancia roda cada job por vez.
CREATE TABLE shedlock (
    name        varchar(64)  NOT NULL PRIMARY KEY,
    lock_until  timestamptz  NOT NULL,
    locked_at   timestamptz  NOT NULL,
    locked_by   varchar(255) NOT NULL
);

-- ------------------------------------------------------------------------------------------ RLS
ALTER TABLE lembrete ENABLE ROW LEVEL SECURITY;
ALTER TABLE lembrete FORCE ROW LEVEL SECURITY;
CREATE POLICY lembrete_tenant ON lembrete
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE notificacao_envio ENABLE ROW LEVEL SECURITY;
ALTER TABLE notificacao_envio FORCE ROW LEVEL SECURITY;
CREATE POLICY notificacao_envio_tenant ON notificacao_envio
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());

ALTER TABLE recorrencia_execucao ENABLE ROW LEVEL SECURITY;
ALTER TABLE recorrencia_execucao FORCE ROW LEVEL SECURITY;
CREATE POLICY recorrencia_execucao_tenant ON recorrencia_execucao
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());
