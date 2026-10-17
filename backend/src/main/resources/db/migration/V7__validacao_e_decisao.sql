-- Semana 4: arquivo repetido (mesmo hash na mesma solicitacao) e a decisao do escritorio sobre cada item.

ALTER TABLE arquivo ADD COLUMN duplicado_de uuid REFERENCES arquivo (id) ON DELETE SET NULL;

ALTER TABLE solicitacao_item
    ADD COLUMN decidido_em  timestamptz,
    ADD COLUMN decidido_por uuid REFERENCES usuario (id) ON DELETE SET NULL;
