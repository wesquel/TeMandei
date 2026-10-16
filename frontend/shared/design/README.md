# Tokens do design system

Copiados de `../../design system/tokens/` (cores, tipografia, espaçamento) e carregados em `styles` de
`office-app` e `client-page` no `angular.json`.

Pendências antes de usar em produção (tarefa 1.11 e 3.9):
- **Fontes:** o `styles.css` original importa Figtree, Atkinson Hyperlegible Next e IBM Plex Mono do Google
  Fonts. Isso envia o IP do cliente final ao Google e contradiz a regra de nenhum rastreador na página do
  cliente. Hospedar as fontes (woff2) dentro do projeto e remover o `@import`.
- **Cores em `oklch`:** celulares Android antigos podem não suportar. Gerar valores de reserva em hex
  (`color: #xxxxxx; color: oklch(...)`) pelo menos para a `client-page`.
