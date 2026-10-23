-- Asaas no lugar do simulador de gateway.
-- O simulador (fake_*) deixa de existir: nada da aplicacao o usava alem dele mesmo.
DROP TABLE IF EXISTS fake_entrega;
DROP TABLE IF EXISTS fake_config;
DROP TABLE IF EXISTS fake_assinatura;

-- O Asaas exige o CPF ou CNPJ do cliente para criar a cobranca; o escritorio informa na tela Assinatura. Guardado so com letras e
-- numeros (o CNPJ pode ser alfanumerico a partir de 2026): 11 caracteres de CPF ou 12 de CNPJ mais 2 digitos verificadores.
ALTER TABLE escritorio ADD COLUMN documento_cobranca text
    CHECK (documento_cobranca IS NULL OR documento_cobranca ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$');
