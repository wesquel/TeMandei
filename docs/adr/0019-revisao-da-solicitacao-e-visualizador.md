# 0019. Revisão da solicitação: seções separadas, janelas e visualizador de arquivo

Status: aceita (refina o ADR 0013 na parte do download; usa as convenções de formulário do ADR 0015)

A tela da solicitação juntava tudo na mesma página: andamento, link, itens e histórico (sempre aberto), com botões soltos e
nomes de arquivo que quebravam a linha. Para quem revisa dezenas de solicitações por dia, o que importa é ver o que falta,
conferir cada item e decidir sem perder o lugar.

## Estrutura da tela

- **Cabeçalho:** título, cliente, contato e prazo; à direita o status e o botão **Histórico**.
- **Andamento e link:** dois cartões. Gerar e revogar link pedem confirmação.
- **Itens da solicitação:** bloco à parte, com cabeçalho próprio ("5 de 12 itens prontos · 7 para revisar") e as ações da
  solicitação: **Aceitar todos os enviados** (verde, `an-btn-success`) e, ao lado, **Concluir solicitação** (maior e com
  sombra: é a ação final). Cada item é uma faixa com borda verde (aceito) ou vermelha (correção pedida) e, no rodapé,
  **Pedir correção** e **Aceitar** juntos e à direita, junto do que está sendo conferido.
- **Arquivos:** etiqueta do tipo (PDF, PNG, XLSX…), nome curto, tamanho e quando chegou, com **Visualizar** e **Baixar**. O nome
  curto mantém o começo, o fim e a extensão ("WhatsApp Image 2026-…revisada v2.png"); o inteiro fica no `title` e no
  visualizador. A página do cliente usa a mesma regra.

## Janelas (`app-dialog`, sobre o `<dialog>` nativo)

O navegador cuida do foco preso, do Esc e do fundo inerte. Três formas: `center` (confirmações), `wide` (visualizador) e
`drawer` (histórico). Gerar link: "Gerar um novo link?" com aviso de que **o link atual vai parar de funcionar** (quem já o
recebeu não abre mais a solicitação); sem link ativo, só explica que o novo aparece uma única vez. Revogar tem a sua
confirmação. Cancelar não muda nada.

## Visualizar sem baixar

- `POST /api/solicitacoes/{id}/arquivos/{fileId}/visualizar` devolve uma URL assinada de **10 minutos** (quem lê um PDF pede
  trechos por um tempo) e grava `ARQUIVO_VISUALIZADO` na trilha, com quem viu, como já era com o download.
- **Só PDF, JPEG e PNG** (`VIEWABLE_TYPES`): são os tipos que o servidor inspeciona (PDF sem script nem senha; imagens
  recodificadas). O resto responde 409 `PREVISAO_INDISPONIVEL` e a tela oferece baixar. Planilha, XML e OFX nunca são exibidos
  inline pelo navegador.
- A porta `FileStorage` ganhou `signedView(key, name, contentType, validity)`. No armazenamento local a assinatura cobre a
  operação (`VIEW`), o nome e o tipo, então a URL não serve para mudar o tipo nem vira download. A resposta sai com
  `Content-Disposition: inline`, o tipo vindo da assinatura (nunca sniffado), `nosniff`, `frame-ancestors 'self'` e
  `Cache-Control: private, no-store`. Na Fase B o S3 faz o equivalente com `response-content-disposition=inline`.
- **`X-Frame-Options`:** passou de `DENY` para `SAMEORIGIN` em toda a API, porque o painel mostra o PDF num iframe do próprio
  site. Outros sites continuam sem poder embutir nada daqui.
- Imagem aparece num `<img>`; PDF, num `<iframe>` (no celular, alguns navegadores só mostram a primeira página: há "Abrir em
  nova aba"). Para ir e voltar entre os arquivos do mesmo item há **Anterior** e **Próxima**.

## Consequências

- Testes: visualização inline (cabeçalhos, tipo, trilha), recusa de tipos sem prévia, escritório alheio e acesso anônimo, e o
  contrato do armazenamento (URL de visualização não troca o tipo nem vira download).
- e2e (`flow-requests.mjs`, 106 verificações): histórico fechado por padrão, janelas de confirmação, visualizador de imagem e de
  PDF, nomes curtos, botões verdes e posição dos botões de decisão.
