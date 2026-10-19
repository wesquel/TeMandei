-- Troca de e-mail pela tela: o link vai para o endereco NOVO e so depois de aberto o endereco da conta muda.
ALTER TABLE token_conta ADD COLUMN novo_email text;
ALTER TABLE token_conta DROP CONSTRAINT token_conta_tipo_check;
ALTER TABLE token_conta ADD CONSTRAINT token_conta_tipo_check CHECK (tipo IN ('REDEFINIR_SENHA', 'VERIFICAR_EMAIL', 'TROCAR_EMAIL'));
