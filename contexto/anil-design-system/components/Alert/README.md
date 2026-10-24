# Alert

Mensagem contextual com ícone, título e corpo, em quatro tons.

**O consumidor fornece:** `tone` (`info` | `success` | `warning` | `danger`), `title` e `children` (corpo).

- O título diz o quê; o corpo diz o que fazer.
- `danger` anuncia com `role="alert"`; os demais com `role="status"`.
- Para notificações temporárias use um toast (fora deste sistema por enquanto).
