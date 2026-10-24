# Input

Campo de texto com rótulo, dica, estado de erro e ícone opcional à esquerda.

**O consumidor fornece:** `label`, `placeholder`, `hint`, `error` (string mostra a mensagem e marca o campo como inválido), `icon` e qualquer atributo nativo de `<input>` (`value`, `onChange`, `type`).

- Sempre dê um `label` visível; em barras de busca compactas, use `aria-label`.
- A mensagem de erro diz como corrigir: "Informe um valor numérico.", não "Inválido".
- Altura 40px, igual ao `Button` `md`, para alinhar em barras de filtro.
