# 0013. Validação de arquivos pelos bytes, imagens recodificadas e HEIC

Status: aceita

O arquivo que chega pela URL assinada só passa a contar para a solicitação depois de uma inspeção do conteúdo
(`FileInspector`, módulo `files`), feita no "concluir envio":

- **Tipo verdadeiro:** a extensão diz o que o cliente acha que enviou; só vale se os primeiros bytes (magic bytes) baterem.
  Um executável renomeado para `.pdf` é recusado.
- **PDF:** recusa o que pede senha e o que carrega `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile`, `/EF` ou `/RichMedia`,
  percorrendo os objetos já decodificados (OpenPDF), inclusive dicionários aninhados e fluxos de objetos comprimidos.
- **XLSX:** recusa macros (`vbaProject.bin`, planilhas de macro, tipo `macroEnabled`), objetos embutidos, caminhos com `../`
  e zip bombs. O tamanho descompactado e a razão de compressão são medidos ao descompactar de verdade (limites: 2.000
  entradas, 150 MB por entrada, 300 MB no total, razão 100:1), nunca pelos tamanhos declarados no cabeçalho.
- **JPG e PNG:** decodifica e grava de novo. Isso remove EXIF (incluindo GPS), miniaturas, comentários e qualquer carga
  escondida depois do fim da imagem. A orientação do EXIF é aplicada aos pixels antes de ser descartada (a foto não sai
  deitada). Mais de 100 megapixels é recusado antes de decodificar; acima de 24 megapixels a leitura é reduzida para não
  estourar a memória.
- **CSV, XML, OFX:** precisam ser texto; XML bem formado e **sem DOCTYPE** (bloqueia XXE); OFX com cabeçalho OFX.
- **Repetido:** mesmo hash na mesma solicitação. No mesmo item é recusado; em outro item é aceito e marcado ("mesmo
  arquivo de «Item X»"), porque um PDF único pode legitimamente servir a dois itens.

Arquivo recusado é apagado do armazenamento, fica na tabela como `REJEITADO` com o motivo e gera o evento
`ARQUIVO_REJEITADO`; o cliente recebe uma mensagem em português dizendo o que fazer.

## HEIC

O Java não decodifica HEIC sem biblioteca nativa (teste `heicIsCheckedBySignatureOnlyBecauseJavaCannotDecodeIt`). Decisão:

1. O servidor **aceita** HEIC conferindo só a assinatura `ftyp` (marcas `heic`, `heix`, `mif1`…), **sem recodificar**: o
   conteúdo fica como veio, com EXIF. É a única exceção à regra "imagem sai limpa".
2. A página do cliente **não oferece `.heic`** no seletor de arquivos (`accept` só com `image/*` e as demais extensões).
   Com isso o iPhone converte a foto para JPEG antes de enviar, e o servidor a recodifica como qualquer JPG. HEIC só chega
   por quem escolhe o arquivo à mão no computador.
3. **A confirmar em aparelho real:** o comportamento do iOS com `accept="image/*"` (conversão automática para JPEG).
   Se não converter, o plano é converter no navegador (canvas) antes do envio.

## Consequências

- Os testes e os scripts de e2e passam a enviar PDFs de verdade (`TestFiles.pdf`, `e2e/files.mjs`): conteúdo inventado
  é recusado, de propósito.
- Sem antivírus no MVP (decisão 8): a inspeção estrutural não substitui um antivírus, só fecha as portas mais comuns.
  `VirusScanner` continua como porta vazia.
- O adaptador S3 (Fase B) precisa implementar `FileStorage.replace` (PutObject sobre a mesma chave) e passar nos dois
  testes novos do contrato.
