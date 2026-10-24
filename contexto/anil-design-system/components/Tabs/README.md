# Tabs

Seletor segmentado para alternar visões ou períodos (7d / 30d / 12m).

**O consumidor fornece:** `items` (`[{value, label}]`), `value` + `onChange` (controlado) ou `defaultValue` (não controlado), e `aria-label`.

- De 2 a 5 opções curtas.
- A aba ativa usa `primary` com `on-primary`.
- Para navegação entre páginas use `NavItem`, não `Tabs`.
