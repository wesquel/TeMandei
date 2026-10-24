# StatCard

Card de KPI: rótulo, número grande, variação percentual e sparkline opcional.

**O consumidor fornece:** `label`, `value` (string já formatada, ex. "R$ 128.430"), `icon`, `delta` (número em %, o sinal define a direção), `trend` (`up` | `down`, força a direção), `tone` (`success` | `danger`, força a cor — use quando cair é bom, como churn), `caption` ("vs. mês anterior"), `spark` (array de números) e `sparkColor` (um `var(--chart-N)`).

- Números com `tabular-nums` e formatação pt-BR (ponto de milhar, vírgula decimal).
- A variação sempre leva ícone e sinal (+/−), nunca só cor.
- Use em linhas de 3 ou 4 no topo do dashboard.
