# 0032. Logomarca TeMandei no painel, na página do cliente e na landing

Status: aceita (fonte: `contexto/TeMandei — Logomarca.pdf`, direção A, "documento conferido")

## Decisão

- **Símbolo:** tile arredondado azul `#0013B7` com a folha branca, a dobra laranja `#F26B1D` ("a pontinha laranja é o toque leve do nome") e o visto azul.
  Há uma versão para fundo escuro, com o tile `#3D4AFF`. As outras direções do PDF (envelope-escudo e balão) ficam de fora.
- **Nome:** é **texto**, não imagem: Plus Jakarta Sans ExtraBold (800), espaçamento -4,5%, "Te" na cor principal e "Mandei" em tinta
  (`#11132B`; no tema escuro, lilás `#9EA5FF` e branco). Fica nítido em qualquer tamanho, é lido por leitor de tela e segue o tema. A fonte
  é hospedada no projeto (`@fontsource/plus-jakarta-sans`, só o peso 800): nada de fonte vinda de fora. **O texto do site continua em Roboto**,
  como o PDF pede.
- **Um componente só, em CSS** (`frontend/shared/design/anil/brand.css`): `.logo` > `.logo__mark` + `.logo__name`. O tamanho vem do `font-size`
  do pai (símbolo = 1,5 x; vão = 0,32 x, as proporções da prancha). Vale no painel (menu lateral e celular), nas telas de entrada e cadastro,
  na página do cliente e na landing (cabeçalho e rodapé).
- **O símbolo vai dentro do CSS** (data URI), uma versão por tema: sem pedido extra e sem caminho de arquivo para errar. O painel, a página do
  cliente em `/r/` e a landing em `/assets/` resolvem `url()` de jeitos diferentes, e isso quebrava o build do Angular.
- **Arquivos gerados** por `node tools/gen-brand.mjs` a partir de UM desenho do símbolo: `icon.svg` e `icon-dark.svg`, `favicon-32.png`,
  `favicon.ico` (16, 32 e 48), `apple-touch-icon.png` (sem cantos: o iOS arredonda) e, no painel, `icon-192.png` e `icon-512.png`. A mesma
  ferramenta reescreve os dois símbolos do `brand.css`. Para mudar o desenho, mude na ferramenta e rode de novo.
- `--brand-orange` (`#F26B1D`) existe como token para detalhes pontuais. **Não** é cor de botão: a cor principal continua o Azul Confiança.

## Fora desta etapa

E-mails (texto puro) e o protocolo em PDF ainda não levam o símbolo, e a landing não ganhou o lockup com a frase "Envio e Recebimento seguro e
organizado". Dá para fazer depois, com o mesmo `brand.css` e o `icon.svg`.
