# Button

Botão de ação com cantos levemente arredondados (`radius-sm`, 4px) em quatro variantes e três tamanhos.

**O consumidor fornece:** `children` (rótulo), opcionalmente `variant` (`primary` | `secondary` | `ghost` | `danger`), `size` (`sm` 32px | `md` 40px | `lg` 48px), `icon` / `iconRight` (nome do Material Symbols) e os atributos nativos de `<button>` (`onClick`, `disabled`, `type`).

- Use **um** `primary` por área — a ação principal da tela ou do card.
- `secondary` para ações paralelas (Exportar, Filtrar); `ghost` para ações de baixa ênfase dentro de cards e tabelas.
- `danger` só para ações destrutivas, e sempre com confirmação.
- Botão só com ícone: passe `icon` sem `children` e **sempre** um `aria-label`.
- Rótulos em verbo no infinitivo ou substantivo curto, primeira letra maiúscula: "Exportar", "Novo relatório".
- Não aumente o raio: botões nunca são pílulas.
