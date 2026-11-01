-- Solicitacao que o escritorio desiste de cobrar (ENCERRADA, sem concluir) e o "parada" das atrasadas.
--
-- ENCERRADA e um estado final REVERSIVEL: o escritorio pode reabrir. Os arquivos ja enviados e o protocolo continuam; a retencao
-- passa a contar do encerramento. "Parada" nao e estado: e uma solicitacao atrasada ha dias_parada dias ou mais, e so muda onde
-- ela aparece (grupo proprio, fora do topo do painel e do resumo diario).

ALTER TABLE solicitacao DROP CONSTRAINT solicitacao_status_check;
ALTER TABLE solicitacao ADD CONSTRAINT solicitacao_status_check
    CHECK (status IN ('ABERTA', 'PARCIAL', 'COMPLETA', 'CONCLUIDA', 'ENCERRADA'));

ALTER TABLE solicitacao
    ADD COLUMN encerrada_em     timestamptz,
    ADD COLUMN encerrada_motivo text;

ALTER TABLE escritorio
    ADD COLUMN dias_parada integer NOT NULL DEFAULT 30 CHECK (dias_parada BETWEEN 7 AND 365);
