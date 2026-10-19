-- "Dispensar" o checklist de primeiros passos passa a valer para a pessoa em qualquer navegador (antes ficava so no navegador).
-- ADD COLUMN com valor padrao constante nao reescreve a tabela nem mexe nas politicas de RLS.
ALTER TABLE usuario ADD COLUMN checklist_dispensado boolean NOT NULL DEFAULT false;
