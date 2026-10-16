# Coleta — sistema de design

Produto descrito em `uploads/Analise_Coleta_de_Documentos_Contabilidade_v1.1.pdf` (v1.1, 19/09/2026): ferramenta que pede, cobra e organiza os documentos que um escritório de contabilidade precisa receber dos clientes. "Coleta" é um nome provisório — não há marca nem logo; o nome é sempre escrito em tipo simples.

**Frase-guia:** o sistema sabe três coisas — o que foi pedido, o que chegou e o que falta — e cobra a diferença sozinho.

## Superfícies
- **Link do cliente final** (mobile, sem login): o Sr. João abre no celular, vê os itens e envia cada um no lugar certo.
- **Painel do contador** (desktop): visão "Hoje", solicitações, clientes, modelos.
- **Mensagens** (WhatsApp/e-mail): pedido, lembrete, correção, concluído.

## Conteúdo e tom
- Português do Brasil, "você", frases curtas, verbo no início dos botões ("Enviar arquivo", "Pedir correção").
- Cordial por padrão, firme quando atrasado, nunca agressivo. Sem emoji.
- Sempre dizer quanto falta e qual o prazo: "Faltam 2 itens. Prazo: 5/10."
- Nunca prometer resultado tributário ("evite a malha fina", "declaração sem erros").
- Instruções explicam o que é o documento e onde encontrar, nunca como pagar menos.
- Caixa de frase (sentence case) em tudo, inclusive títulos.

## Fundamentos visuais
- **Fundo:** papel quente (`--paper`), cartões brancos. Sem gradientes, sem texturas, sem imagens decorativas.
- **Cor:** verde-folha (`--primary`) só para ação principal e "aceito". Cinco cores de status são a linguagem central: Pendente (âmbar), Enviado (azul calmo), Aceito (verde), Correção pedida (terracota), Não se aplica (cinza). Status sempre com texto, nunca só cor.
- **Tipo:** Figtree (títulos), Atkinson Hyperlegible Next (texto — escolhida por legibilidade para clientes de qualquer idade), IBM Plex Mono (protocolo, hashes, nomes de arquivo). Texto mínimo 16px no mobile.
- **Raio:** 8 (chips, inputs pequenos), 12 (botões, inputs), 16 (cartões), 24 (telas/folhas). Pill para status.
- **Sombra:** quase nenhuma — borda 1px `--line` + `--shadow-1`. `--shadow-2` só para elementos flutuantes.
- **Espaço:** escala 4/8; generoso. Alvo de toque mínimo 48px.
- **Movimento:** 180ms, ease suave; mudanças de status com fade. Sem bounce.
- **Hover:** fundo um tom mais escuro; **press:** escala 0.98.
- **Layout:** uma coluna no mobile; no painel, barra lateral fixa + conteúdo de até 1120px.

## Iconografia
Lucide (CDN, `lucide-static`), traço 1.75–2px, 18–20px, sempre ao lado de texto. Substituição — não havia ícones na fonte.

## Índice
- `styles.css` → `tokens/colors.css`, `tokens/typography.css`, `tokens/spacing.css`
- `Design System.dc.html` — fundamentos, componentes e telas (link do cliente interativo, painel "Hoje")
- `ref/analise.txt` — texto extraído do documento
