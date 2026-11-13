-- O formulario "Fale com a gente" da landing ficou curto (nome, e-mail e WhatsApp): a equipe e a faixa de clientes deixam de ser obrigatorias.
-- Quem ja esta na tabela continua com as respostas que deu.
ALTER TABLE lista_espera ALTER COLUMN tamanho_equipe DROP NOT NULL;
ALTER TABLE lista_espera ALTER COLUMN faixa_clientes DROP NOT NULL;
