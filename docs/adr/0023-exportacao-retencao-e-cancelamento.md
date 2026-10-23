# 0023. Exportação, retenção e cancelamento (semana 6)

Status: aceita

A semana 6 fecha o ciclo de vida dos dados: o escritório leva tudo embora (ZIP e protocolo), os arquivos dos clientes não ficam
para sempre, e quem cancela tem tempo para exportar antes da exclusão total.

## Exportação

- **ZIP em streaming** (`GET /api/solicitacoes/{id}/zip`): um arquivo por vez, buffer de 64 KB, escrito direto na resposta; a
  conexão com o banco é liberada antes de começar a enviar. Estrutura `Cliente / AAAA-MM Título / NN Item.ext` (o mês é o do prazo),
  mais `00 Respostas.txt` com o que não é arquivo (texto, valor, data, sim/não). Arquivos já comprimidos (PDF, imagem, planilha)
  entram sem recompressão. Arquivo repetido não entra duas vezes; arquivo que sumiu do armazenamento vira uma linha no
  `LEIAME - arquivos não encontrados.txt` em vez de derrubar o download.
- **Nomes** (`ExportNames`): sem barras nem caracteres que o Windows recusa, sem nomes reservados (`CON`, `AUX`...), sem ponto ou
  espaço no fim, no máximo 80/100 caracteres, e colisões viram `(2)`, `(3)` sem diferenciar maiúsculas (como no Windows). As chaves
  no armazenamento continuam aleatórias: nada disso vaza para lá.
- **Protocolo em PDF** (`GET /api/solicitacoes/{id}/protocolo.pdf`, OpenPDF): dados da solicitação, cada item com o que chegou
  (nome, tamanho, SHA-256 abreviado, se foi apagado), lembretes enviados, e a linha do tempo completa da trilha. Respostas de itens
  **sensíveis não são impressas**. Texto que a fonte padrão não desenha vira `?` em vez de quebrar o documento.
- Os dois deixam evento na trilha (`ZIP_BAIXADO`, `PROTOCOLO_BAIXADO`) com quem pediu.
- **Teste de memória** (6.8): 30 arquivos de 10 MB (300 MB) passam pelo servidor e o pico da geração antiga da JVM fica abaixo de
  120 MB. Se o ZIP ou um arquivo inteiro fosse montado na memória, o G1 o guardaria como objeto "humongous" na geração antiga e o
  pico subiria centenas de MB, então a medida pega a regressão sem depender de limitar o heap.

## Retenção

- Data de exclusão (`solicitacao.apagar_em`): **conclusão + dias de retenção do escritório**; enquanto não conclui, **prazo +
  dias**. Mudar a retenção em Configurações recalcula todas (e reinicia o aviso).
- Job (dentro do `NotificationEngine`, por escritório): **7 dias antes**, os administradores recebem um e-mail (uma vez); no dia,
  os objetos são apagados do armazenamento **primeiro** e o banco é atualizado **depois** (`arquivo.status = REMOVIDO`,
  `apagado_em`, evento `ARQUIVOS_APAGADOS`), de modo que uma queda no meio só repete trabalho. Ficam o nome, o tamanho e o hash: **o
  protocolo permanece**. Envios que nunca terminaram (`ENVIANDO` há mais de um dia) também são limpos.
- Pedido já sem arquivos recusa novos envios (`ARQUIVOS_APAGADOS`); a página do cliente diz até quando o escritório guarda o que
  ele enviar, e depois que já apagou.

## Configurações do escritório

Nome, fuso, retenção (7 a 365 dias; o teto sobe no futuro, V22), **janela dos lembretes** (hora inicial e final no fuso do escritório; o envio padrão é às 9h,
ou na primeira hora da janela), nome do remetente e "responder para" (resolve o que o ADR 0022 deixou sem tela) e **logo**.
Todos consultam, só administradores alteram (`SecurityConfig`). O logo é PNG ou JPG de até 512 KB, conferido e recodificado pelos
bytes (`FileInspector`, o mesmo das imagens dos clientes), guardado pelo `FileStorage` (nova operação `put`, só para objetos
pequenos gerados no servidor) e entregue à página do cliente por uma rota própria que usa o token do link, fora do carregamento
inicial.

## Cancelamento e exclusão total

- O administrador cancela com a **senha** (pedido grava `cancelado_em` e `exclusao_em = +30 dias`). Nesse período o escritório
  **só exporta**: não cria solicitações, os lembretes, o resumo e as recorrências param, e os administradores recebem aviso na hora e
  7 dias antes do fim. **Reativar** desfaz o pedido a qualquer momento antes do prazo.
- Vencidos os 30 dias, o job apaga **tudo**: primeiro os objetos do armazenamento (arquivos e logo), depois as linhas, **inclusive a
  trilha de eventos**, pela função `excluir_escritorio_definitivo`. A trilha é só de inserção para a aplicação e para o papel de
  sistema (migração V6); a função roda como o dono do schema (`SECURITY DEFINER`), só o papel de sistema pode chamá-la, e a política que
  permite apagar eventos vale apenas para o dono. Um teste confere que, depois da exclusão, **nenhuma tabela com `escritorio_id`**
  guarda linha do escritório (uma tabela nova esquecida na função faz o teste falhar) e que a aplicação não consegue chamar a função.
- A ligação com a assinatura (cancelar a cobrança) vem na semana 7.

## Consequências

- O motor de notificações passa a cuidar também de retenção e exclusão (um só agendador, uma só trava).
- O interceptor de 401 do painel ignora `SENHA_INCORRETA`: senha errada numa confirmação não derruba a sessão.
- `RequestView` e `PublicRequestView` ganharam as datas de retenção; a página do cliente cresceu ~1 KB (72,4 KB de gzip).
