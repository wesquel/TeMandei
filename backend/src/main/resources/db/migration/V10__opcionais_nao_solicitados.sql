-- Um item opcional do modelo pode ficar de fora do pedido ao cliente: ele continua na solicitacao (o escritorio ve e pode
-- solicitar depois), mas o cliente nao o ve e ele nao entra no andamento enquanto solicitado = false.

ALTER TABLE solicitacao_item ADD COLUMN solicitado boolean NOT NULL DEFAULT true;
