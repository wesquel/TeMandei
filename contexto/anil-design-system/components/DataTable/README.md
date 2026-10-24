# DataTable

Tabela de dados com cabeçalho em `overline`, linhas com divisória `border` e hover em `surface-2`.

**O consumidor fornece:** `columns` (`[{key, header, align?: 'right', mono?: true, render?: (row) => node}]`) e `rows` (objetos; `id` vira a key).

- Alinhe números e valores monetários à direita (`align: 'right'`).
- IDs e códigos com `mono: true`.
- Coloque dentro de um `Card flush` para que encoste nas bordas.
- Mais de 10 linhas: pagine; não role a tabela dentro do card.
