-- A retencao maxima dos arquivos dos clientes e de 365 dias (antes aceitava ate 3650). Pode subir no futuro; por ora fica assim.
-- Quem estava acima passa para 365. A data de apagar de solicitacoes ja agendadas NAO e recalculada aqui: nada e apagado antes do
-- que estava combinado; a proxima mudanca de retencao pelo escritorio recalcula normalmente.
ALTER TABLE escritorio NO FORCE ROW LEVEL SECURITY;
UPDATE escritorio SET dias_retencao = 365 WHERE dias_retencao > 365;
ALTER TABLE escritorio FORCE ROW LEVEL SECURITY;

ALTER TABLE escritorio DROP CONSTRAINT IF EXISTS escritorio_dias_retencao_check;
ALTER TABLE escritorio ADD CONSTRAINT escritorio_dias_retencao_check CHECK (dias_retencao BETWEEN 7 AND 365);
