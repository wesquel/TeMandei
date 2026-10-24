# ProgressBar

Barra de progresso de 8px com rótulo e valor.

**O consumidor fornece:** `value`, `max` (padrão 100), `label`, `valueText` (substitui o percentual), `tone` (`success` | `warning` | `danger`) e `showValue`.

- Use para metas e consumo de cota. Para carregamento indeterminado use um spinner.
- Mude o `tone` por limite (ex. ≥90% = `warning`), e diga isso no rótulo ou valor.
