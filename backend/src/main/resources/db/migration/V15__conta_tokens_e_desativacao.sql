-- Conta (itens de seguranca da semana 9): redefinicao de senha, verificacao de e-mail e desativacao de usuarios.

-- E-mail confirmado pelo dono (pelo link recebido). As contas que ja existem ficam como confirmadas: nao ha o que cobrar delas.
ALTER TABLE usuario ADD COLUMN email_verificado_em timestamptz;
UPDATE usuario SET email_verificado_em = criado_em;

-- Usuario desativado: nao entra, nao recebe avisos e nao ocupa vaga do plano, mas continua existindo (solicitacoes e convites
-- apontam para ele). Reativar devolve o acesso.
ALTER TABLE usuario ADD COLUMN desativado_em timestamptz;

-- Tokens de uso unico enviados por e-mail. Como o convite, so o SHA-256 do token fica no banco, e a linha e achada pelo hash
-- (escopo de busca do RLS) antes de se saber o escritorio.
CREATE TABLE token_conta (
    id            uuid PRIMARY KEY,
    escritorio_id uuid        NOT NULL REFERENCES escritorio (id),
    usuario_id    uuid        NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
    tipo          text        NOT NULL CHECK (tipo IN ('REDEFINIR_SENHA', 'VERIFICAR_EMAIL')),
    token_hash    text        NOT NULL UNIQUE,
    expira_em     timestamptz NOT NULL,
    usado_em      timestamptz,
    criado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX token_conta_usuario_idx ON token_conta (usuario_id, tipo, criado_em DESC);

ALTER TABLE token_conta ENABLE ROW LEVEL SECURITY;
ALTER TABLE token_conta FORCE ROW LEVEL SECURITY;
CREATE POLICY token_conta_select ON token_conta FOR SELECT
    USING (escritorio_id = app_current_escritorio() OR token_hash = app_lookup_hash());
CREATE POLICY token_conta_insert ON token_conta FOR INSERT
    WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY token_conta_update ON token_conta FOR UPDATE
    USING (escritorio_id = app_current_escritorio())
    WITH CHECK (escritorio_id = app_current_escritorio());
CREATE POLICY token_conta_delete ON token_conta FOR DELETE
    USING (escritorio_id = app_current_escritorio());

-- A exclusao total (V12/V13) tambem leva os tokens de conta.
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
    DELETE FROM token_conta WHERE escritorio_id = alvo;
    DELETE FROM uso_aviso WHERE escritorio_id = alvo;
    DELETE FROM assinatura_evento WHERE escritorio_id = alvo;
    DELETE FROM assinatura WHERE escritorio_id = alvo;
    DELETE FROM usuario WHERE escritorio_id = alvo;
    DELETE FROM escritorio WHERE id = alvo;
    PERFORM set_config('app.escritorio_id', '', true);
END
$$;
