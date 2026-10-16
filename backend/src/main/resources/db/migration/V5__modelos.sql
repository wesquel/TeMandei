-- Modelos de solicitacao: itens, sequencia de lembretes e a biblioteca pronta em portugues (escritorio_id nulo).
-- A biblioteca e somente leitura para os escritorios; cada escritorio copia um modelo para poder edita-lo.

CREATE TABLE modelo (
    id                    uuid PRIMARY KEY,
    escritorio_id         uuid REFERENCES escritorio (id),          -- nulo = biblioteca global
    nome                  text        NOT NULL,
    descricao             text,
    categoria             text        NOT NULL DEFAULT 'OUTRO'
        CHECK (categoria IN ('IRPF', 'FECHAMENTO_MENSAL', 'ADMISSAO', 'ABERTURA_EMPRESA', 'OUTRO')),
    idioma                text        NOT NULL DEFAULT 'pt-BR',
    pais                  text        NOT NULL DEFAULT 'BR',
    prazo_padrao_dias     integer     NOT NULL DEFAULT 5 CHECK (prazo_padrao_dias BETWEEN 1 AND 90),
    -- [{"ref":"INICIO"|"PRAZO","dias":n,"alertaContador":bool}]; o job de lembretes (semana 5) le isto
    sequencia_lembretes   jsonb       NOT NULL DEFAULT '[
        {"ref":"INICIO","dias":0},{"ref":"INICIO","dias":2},{"ref":"PRAZO","dias":-1},
        {"ref":"PRAZO","dias":0},{"ref":"PRAZO","dias":1},{"ref":"PRAZO","dias":3,"alertaContador":true}]'::jsonb,
    revisado_por_contador boolean     NOT NULL DEFAULT false,
    origem_id             uuid REFERENCES modelo (id) ON DELETE SET NULL,   -- modelo de onde esta copia saiu
    arquivado_em          timestamptz,
    criado_em             timestamptz NOT NULL DEFAULT now(),
    atualizado_em         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX modelo_escritorio_idx ON modelo (escritorio_id, arquivado_em);

CREATE TABLE modelo_item (
    id                   uuid PRIMARY KEY,
    escritorio_id        uuid REFERENCES escritorio (id),            -- igual ao do modelo
    modelo_id            uuid    NOT NULL REFERENCES modelo (id) ON DELETE CASCADE,
    ordem                integer NOT NULL,
    titulo               text    NOT NULL,
    instrucao            text,
    tipo                 text    NOT NULL CHECK (tipo IN ('ARQUIVO', 'TEXTO', 'VALOR', 'DATA', 'SIM_NAO')),
    obrigatorio          boolean NOT NULL DEFAULT true,
    sensivel             boolean NOT NULL DEFAULT false,             -- dado sensivel (saude etc.): protecao extra
    pede_arquivo_se_sim  boolean NOT NULL DEFAULT false,             -- so para SIM_NAO
    CONSTRAINT modelo_item_ordem_uk UNIQUE (modelo_id, ordem) DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT modelo_item_arquivo_so_sim_nao CHECK (NOT pede_arquivo_se_sim OR tipo = 'SIM_NAO')
);
CREATE INDEX modelo_item_modelo_idx ON modelo_item (modelo_id, ordem);

-- Esqueleto da recorrencia mensal (a regra e implementada na semana 5).
CREATE TABLE recorrencia (
    id             uuid PRIMARY KEY,
    escritorio_id  uuid        NOT NULL REFERENCES escritorio (id),
    modelo_id      uuid        NOT NULL REFERENCES modelo (id),
    etiqueta       text,                                          -- nulo = todos os clientes ativos
    dia_do_mes     integer     NOT NULL CHECK (dia_do_mes BETWEEN 1 AND 28),
    prazo_dias     integer     NOT NULL CHECK (prazo_dias BETWEEN 1 AND 90),
    ativa          boolean     NOT NULL DEFAULT true,
    criado_em      timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------ biblioteca (semente)
-- O dono das tabelas fica fora do RLS enquanto o FORCE nao esta ligado; so ligamos depois de semear.
ALTER TABLE modelo ENABLE ROW LEVEL SECURITY;
ALTER TABLE modelo_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE recorrencia ENABLE ROW LEVEL SECURITY;

INSERT INTO modelo (id, escritorio_id, nome, descricao, categoria, prazo_padrao_dias) VALUES
 ('00000000-0000-4000-8000-0000000000a1', NULL, 'IRPF 2027 — pessoa física',
  'Modelo de partida para a declaração de imposto de renda. Revise com o seu contador antes de usar.', 'IRPF', 15),
 ('00000000-0000-4000-8000-0000000000b1', NULL, 'Fechamento mensal — Simples com funcionários',
  'Modelo de partida para o fechamento do mês. Revise com o seu contador antes de usar.', 'FECHAMENTO_MENSAL', 5),
 ('00000000-0000-4000-8000-0000000000c1', NULL, 'Admissão de funcionário',
  'Modelo de partida para enviar ao funcionário que será admitido. Revise com o seu contador antes de usar.', 'ADMISSAO', 3),
 ('00000000-0000-4000-8000-0000000000d1', NULL, 'Abertura de empresa',
  'Modelo de partida para quem vai abrir uma empresa. Revise com o seu contador antes de usar.', 'ABERTURA_EMPRESA', 7);

-- (modelo, ordem, título, instrução, tipo, obrigatório, sensível, pede arquivo se sim)
INSERT INTO modelo_item (id, escritorio_id, modelo_id, ordem, titulo, instrucao, tipo, obrigatorio, sensivel, pede_arquivo_se_sim)
SELECT gen_random_uuid(), NULL, m.id, v.ordem, v.titulo, v.instrucao, v.tipo, v.obrigatorio, v.sensivel, v.pede
FROM (VALUES
 -- IRPF 2027
 ('a1', 1, 'Declaração do ano passado', 'Só se não foi feita por este escritório.', 'ARQUIVO', false, false, false),
 ('a1', 2, 'Informe do empregador', 'Peça ao RH ou baixe no portal da empresa. Um por empregador.', 'ARQUIVO', true, false, false),
 ('a1', 3, 'Informes de bancos e corretoras', 'Um por instituição, inclusive contas digitais.', 'ARQUIVO', true, false, false),
 ('a1', 4, 'Aposentadoria ou pensão (INSS)', 'Informe disponível no aplicativo ou no site do INSS.', 'ARQUIVO', false, false, false),
 ('a1', 5, 'Despesas médicas e odontológicas', 'Recibos e notas com nome e CPF ou CNPJ de quem prestou o serviço.', 'ARQUIVO', false, true, false),
 ('a1', 6, 'Plano de saúde', 'Informe anual da operadora.', 'ARQUIVO', false, true, false),
 ('a1', 7, 'Despesas com educação', 'Comprovantes de escola ou faculdade.', 'ARQUIVO', false, false, false),
 ('a1', 8, 'Dependentes', 'Nome, CPF e data de nascimento de cada um.', 'TEXTO', false, false, false),
 ('a1', 9, 'Comprou ou vendeu imóvel ou veículo?', 'Se sim, envie o contrato ou a nota e os comprovantes de pagamento.', 'SIM_NAO', true, false, true),
 ('a1', 10, 'Recebeu ou pagou aluguel?', 'Se sim, envie o contrato e os recibos.', 'SIM_NAO', true, false, true),
 ('a1', 11, 'Lucros e dividendos recebidos', 'Informe de cada empresa que pagou lucros ou dividendos a você.', 'ARQUIVO', false, false, false),
 ('a1', 12, 'Conta para restituição', 'Banco, agência e conta.', 'TEXTO', true, false, false),
 -- Fechamento mensal
 ('b1', 1, 'Extratos de todas as contas', 'PDF do dia 1 ao último dia do mês, de TODAS as contas da empresa.', 'ARQUIVO', true, false, false),
 ('b1', 2, 'Maquininhas e contas de pagamento', 'Relatório de vendas e repasses do mês.', 'ARQUIVO', true, false, false),
 ('b1', 3, 'Comprovantes de despesas', 'Boletos pagos, recibos e notas que não chegaram por e-mail.', 'ARQUIVO', true, false, false),
 ('b1', 4, 'Fatura do cartão da empresa', 'Se a empresa tiver cartão próprio.', 'ARQUIVO', false, false, false),
 ('b1', 5, 'Contratos novos no mês?', 'Empréstimos, financiamentos, aluguel ou compra de bens. Se sim, envie os documentos.', 'SIM_NAO', true, false, true),
 ('b1', 6, 'Eventos da folha', 'Horas extras, faltas, comissões e adiantamentos por funcionário.', 'TEXTO', true, false, false),
 ('b1', 7, 'Admissões ou demissões?', 'Se sim, o escritório envia outro link específico.', 'SIM_NAO', true, false, false),
 ('b1', 8, 'Observações', 'Aconteceu algo diferente neste mês?', 'TEXTO', false, false, false),
 -- Admissão
 ('c1', 1, 'Documento de identidade com foto', 'Frente e verso, legíveis.', 'ARQUIVO', true, true, false),
 ('c1', 2, 'Carteira de Trabalho Digital', 'Print da tela com o número.', 'ARQUIVO', true, false, false),
 ('c1', 3, 'Comprovante de residência', 'Emitido nos últimos 3 meses.', 'ARQUIVO', true, false, false),
 ('c1', 4, 'Dados bancários para o salário', 'Banco, agência e conta em seu nome.', 'TEXTO', true, false, false),
 ('c1', 5, 'Certidões dos filhos', 'Se houver filhos menores.', 'ARQUIVO', false, true, false),
 ('c1', 6, 'Exame admissional (ASO)', 'Entregue pela clínica. É um dado de saúde.', 'ARQUIVO', true, true, false),
 ('c1', 7, 'Dados complementares', 'Endereço, escolaridade, contato de emergência e se usa vale-transporte.', 'TEXTO', true, false, false),
 -- Abertura de empresa
 ('d1', 1, 'Documento com foto e CPF dos sócios', 'Um por sócio, frente e verso, legíveis.', 'ARQUIVO', true, true, false),
 ('d1', 2, 'Comprovante de residência dos sócios', 'Emitido nos últimos 3 meses.', 'ARQUIVO', true, false, false),
 ('d1', 3, 'Estado civil e regime de bens', 'De cada sócio.', 'TEXTO', true, false, false),
 ('d1', 4, 'Endereço da empresa', 'Endereço completo do imóvel onde a empresa vai funcionar.', 'TEXTO', true, false, false),
 ('d1', 5, 'Inscrição do imóvel (IPTU)', 'Carnê ou consulta do IPTU do imóvel.', 'ARQUIVO', true, false, false),
 ('d1', 6, 'Atividades da empresa', 'O que a empresa vai fazer, com o máximo de detalhes.', 'TEXTO', true, false, false),
 ('d1', 7, 'Capital social e divisão entre os sócios', 'Valor do capital e a participação de cada sócio.', 'TEXTO', true, false, false),
 ('d1', 8, 'Opções de nome da empresa', 'Três opções, em ordem de preferência.', 'TEXTO', true, false, false)
) AS v(chave, ordem, titulo, instrucao, tipo, obrigatorio, sensivel, pede)
JOIN modelo m ON m.id = ('00000000-0000-4000-8000-0000000000' || v.chave)::uuid;

-- ---------------------------------------------------------------------- RLS
ALTER TABLE modelo FORCE ROW LEVEL SECURITY;
ALTER TABLE modelo_item FORCE ROW LEVEL SECURITY;
ALTER TABLE recorrencia FORCE ROW LEVEL SECURITY;

-- Todos leem a biblioteca (escritorio_id nulo) e os proprios modelos; so o proprio escritorio escreve.
CREATE POLICY modelo_select ON modelo FOR SELECT
    USING (escritorio_id IS NULL OR escritorio_id = app_current_escritorio());
CREATE POLICY modelo_insert ON modelo FOR INSERT WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY modelo_update ON modelo FOR UPDATE
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY modelo_delete ON modelo FOR DELETE USING (escritorio_id = app_current_escritorio());

CREATE POLICY modelo_item_select ON modelo_item FOR SELECT
    USING (escritorio_id IS NULL OR escritorio_id = app_current_escritorio());
CREATE POLICY modelo_item_insert ON modelo_item FOR INSERT WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY modelo_item_update ON modelo_item FOR UPDATE
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY modelo_item_delete ON modelo_item FOR DELETE USING (escritorio_id = app_current_escritorio());

CREATE POLICY recorrencia_tenant ON recorrencia
    USING (escritorio_id = app_current_escritorio()) WITH CHECK (escritorio_id = app_current_escritorio());
