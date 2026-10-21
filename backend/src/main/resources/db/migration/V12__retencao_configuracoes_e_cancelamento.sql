-- Semana 6: retencao dos arquivos, configuracoes do escritorio (logo, horario dos lembretes) e cancelamento com exclusao total.

-- ------------------------------------------------------------------ configuracoes do escritorio
ALTER TABLE escritorio
    ADD COLUMN logo_chave      text,                      -- chave no armazenamento (FileStorage); nulo = sem logo
    ADD COLUMN logo_tipo       text CHECK (logo_tipo IN ('image/png', 'image/jpeg')),
    ADD COLUMN lembrete_inicio smallint NOT NULL DEFAULT 8  CHECK (lembrete_inicio BETWEEN 0 AND 22),
    ADD COLUMN lembrete_fim    smallint NOT NULL DEFAULT 20 CHECK (lembrete_fim BETWEEN 1 AND 23),
    ADD COLUMN cancelado_em    timestamptz,               -- pedido de cancelamento: so exportar, ate exclusao_em
    ADD COLUMN exclusao_em     timestamptz,               -- depois disso o job apaga tudo do escritorio
    ADD COLUMN aviso_exclusao_em timestamptz,             -- aviso dos 7 dias finais ja enviado
    ADD CONSTRAINT escritorio_janela_lembretes CHECK (lembrete_inicio < lembrete_fim),
    ADD CONSTRAINT escritorio_cancelamento CHECK ((cancelado_em IS NULL) = (exclusao_em IS NULL));

-- ------------------------------------------------------------------------ retencao dos arquivos
-- apagar_em ja existe (V6). Aqui ficam o aviso de 7 dias e a marca de que os arquivos ja foram apagados; o protocolo
-- (metadados, trilha de eventos) permanece.
ALTER TABLE solicitacao
    ADD COLUMN aviso_retencao_em    timestamptz,
    ADD COLUMN arquivos_apagados_em timestamptz;
CREATE INDEX solicitacao_retencao_idx ON solicitacao (apagar_em) WHERE arquivos_apagados_em IS NULL;

-- Solicitacoes que ja existem passam a ter data de exclusao: conclusao (ou prazo) + dias de retencao do escritorio.
UPDATE solicitacao s
SET apagar_em = coalesce(s.concluida_em, s.prazo::timestamptz) + e.dias_retencao * interval '1 day'
FROM escritorio e
WHERE e.id = s.escritorio_id AND s.apagar_em IS NULL;

ALTER TABLE notificacao_envio DROP CONSTRAINT notificacao_envio_tipo_check;
ALTER TABLE notificacao_envio ADD CONSTRAINT notificacao_envio_tipo_check CHECK (tipo IN
    ('LEMBRETE', 'AVISO_MANUAL', 'CLIENTE_COMPLETOU', 'RESUMO_DIARIO', 'ALERTA_CONTADOR', 'AVISO_RETENCAO', 'AVISO_CANCELAMENTO'));

-- ----------------------------------------------------------------- exclusao total do escritorio
-- A trilha de eventos e so de insercao: nem a aplicacao nem o papel de sistema apagam eventos (V6). A exclusao total de um
-- escritorio cancelado (LGPD) passa por esta funcao, que roda como o DONO do schema e so o papel de sistema pode chamar.
-- A politica abaixo vale apenas para o dono, que nunca e usado em requisicoes.
GRANT DELETE ON evento TO temandei_owner;
CREATE POLICY evento_exclusao_total ON evento FOR DELETE TO temandei_owner USING (true);

CREATE FUNCTION excluir_escritorio_definitivo(alvo uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
    -- as demais politicas liberam as linhas do escritorio do contexto
    PERFORM set_config('app.escritorio_id', alvo::text, true);
    DELETE FROM evento WHERE escritorio_id = alvo;
    DELETE FROM notificacao_envio WHERE escritorio_id = alvo;
    DELETE FROM recorrencia_execucao WHERE escritorio_id = alvo;
    DELETE FROM recorrencia WHERE escritorio_id = alvo;
    DELETE FROM solicitacao WHERE escritorio_id = alvo;       -- itens, links, arquivos e lembretes saem em cascata
    DELETE FROM cliente_ativo_mes WHERE escritorio_id = alvo;
    DELETE FROM cliente WHERE escritorio_id = alvo;           -- contatos saem em cascata
    DELETE FROM modelo_item WHERE escritorio_id = alvo;
    DELETE FROM modelo WHERE escritorio_id = alvo;
    DELETE FROM convite WHERE escritorio_id = alvo;
    DELETE FROM codigo_recuperacao WHERE escritorio_id = alvo;
    DELETE FROM usuario WHERE escritorio_id = alvo;
    DELETE FROM escritorio WHERE id = alvo;
    PERFORM set_config('app.escritorio_id', '', true);
END
$$;

REVOKE ALL ON FUNCTION excluir_escritorio_definitivo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION excluir_escritorio_definitivo(uuid) TO temandei_system;
