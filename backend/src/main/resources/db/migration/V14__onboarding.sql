-- Onboarding (semana 8): checklist de 3 passos na tela inicial e e-mails dos dias 0, 1, 3, 7 e 12 depois do cadastro.
-- Os e-mails usam a mesma fila dos demais avisos (notificacao_envio): um por administrador por passo, reavaliados na hora de sair.

-- Dicas de inicio: o administrador pode desligar na tela Seguranca (padrao: ligado).
ALTER TABLE usuario ADD COLUMN dicas_inicio boolean NOT NULL DEFAULT true;

ALTER TABLE notificacao_envio DROP CONSTRAINT notificacao_envio_tipo_check;
ALTER TABLE notificacao_envio ADD CONSTRAINT notificacao_envio_tipo_check CHECK (tipo IN
    ('LEMBRETE', 'AVISO_MANUAL', 'CLIENTE_COMPLETOU', 'RESUMO_DIARIO', 'ALERTA_CONTADOR', 'AVISO_RETENCAO', 'AVISO_CANCELAMENTO',
     'ONBOARDING'));

-- Qual dia da sequencia (0, 1, 3, 7 ou 12) e este e-mail.
ALTER TABLE notificacao_envio ADD COLUMN passo integer CHECK (passo IN (0, 1, 3, 7, 12));
CREATE UNIQUE INDEX notificacao_onboarding_uk ON notificacao_envio (usuario_id, passo) WHERE tipo = 'ONBOARDING';
