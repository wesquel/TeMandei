# Roteiro: vídeo de tutorial para o escritório iniciante

**Título sugerido:** Como pedir documentos ao seu cliente em menos de 5 minutos (TeMandei)
**Duração:** cerca de 5 min 30 s · **Formato:** gravação de tela em 1080p, narração em off, tom de colega ("você"), frases curtas.
**Personagens (dados inventados):** Ana Souza, da *Ana Contabilidade* (quem usa o painel) e Maria, da *Padaria Pão Quente* (a cliente).
**Fio da história:** cadastrar o cliente → pedir os documentos → o cliente envia só parte → o sistema cobra sozinho → o cliente conclui → a Ana confere, conclui e baixa o ZIP.

---

## Antes de gravar

1. **Dia e hora:** o sistema não envia e-mail em fim de semana, feriado ou fora das 8h–20h. Em **dia útil dentro do horário**, tudo funciona normal. **Em qualquer outro momento** (sábado, noite), use o relógio adiantado do item 2: a aplicação passa a achar que é o próximo dia útil às 10h, e o e-mail do link e os lembretes saem de verdade. Vale só para desenvolvimento e não sobe em produção.
2. **Ambiente no ar:** `make up`, `make fronts` e o backend: `make backend` em dia útil dentro do horário, ou **`make backend-dia-util`** nos outros casos (aviso `RELOGIO ADIANTADO` no log). Se o backend antigo estiver preso na porta 8080 (acontece quando ele escuta só em IPv6), encerre-o antes. Faça login de novo depois de reiniciar.
3. **Conta do vídeo:** `node e2e/seed-video.mjs` → entra com `video@temandei.local` / `Cafe-com-leite-2026` em http://localhost:4200 (7 clientes na lista, modelo "Fechamento mensal" com 3 obrigatórios e 1 opcional, e-mail confirmado).
4. **Arquivos de exemplo do cliente:** `node e2e/gerar-arquivos-video.mjs` → `e2e/video-arquivos/` (`extrato-bancario.pdf`, `notas-fiscais.pdf`, `folha-pagamento.pdf`).
5. **Passos a passo do painel:** abrem sozinhos na primeira visita e cobririam a tela. No navegador da gravação, uma vez, no console (F12):
   `["clientes-lista","cliente-novo","cliente-editar","solicitacao-nova","solicitacoes-lista","solicitacao","hoje"].forEach(id => localStorage.setItem("temandei.tour." + id, "1"))`
6. **Caixa de e-mail:** abra o Mailpit (http://localhost:8025) e apague tudo ("Delete all") para só aparecerem os e-mails do vídeo. Ele faz o papel da caixa de entrada da Maria e da Ana.
7. **Telas:** painel em janela de 1600×900 com zoom de 110–125%; celular da Maria numa janela com a barra de dispositivo do Chrome (F12 → ícone de celular, iPhone 12 Pro, 390×844). Esconda favoritos e outras abas.
8. **Para refazer do zero:** `make reset-db` (apaga TODO o banco local) e depois o passo 3 de novo.

9. **Tema:** o painel e a página do cliente seguem o tema do computador (nos ensaios apareceram escuros). Escolha claro ou escuro e use o mesmo nas duas janelas, no ícone de sol/lua (rodapé do menu no painel; canto superior direito na página do cliente).
10. **Ritmo no celular:** a página da Maria troca de etapa deslizando (cerca de 0,5 s). Espere o movimento parar antes de narrar o botão. Use exatamente 390×844: com altura menor o bloco "Como vai ser" é recolhido.
11. **Ensaio automático:** `node e2e/ensaio-video.mjs` percorre as 10 cenas numa conta descartável e acusa qualquer botão ou texto diferente do roteiro (capturas em `e2e/shots/ensaio/`). Rode de novo depois de mexer em telas.

**Dados a digitar na cena 1:** nome `Padaria Pão Quente` · etiqueta `Simples` · contato `Maria` · e-mail `maria@paoquente.com.br` · telefone `(11) 91234-5678`.

---

## Cena 0 · Abertura (0:00–0:20)

**Tela:** painel da Ana, página Início, com o menu lateral à vista.

> "Oi! Neste vídeo você vai ver, em menos de cinco minutos, como pedir documentos a um cliente pelo TeMandei: sem WhatsApp perdido e sem planilha. Vamos acompanhar a Ana, de um escritório pequeno, pedindo o fechamento do mês da Padaria Pão Quente."

---

## Cena 1 · Cadastrar o cliente (0:20–1:10)

**Tela e ações**
1. Menu **Clientes**. Mostre a lista cheia por 2 segundos.
2. Clique em **Novo cliente**.
3. Campo **Nome do cliente**: `Padaria Pão Quente`. Em **Etiquetas**: `Simples` (Enter).
4. Em **Primeiro contato**: nome `Maria`, **E-mail** `maria@paoquente.com.br`, **Telefone (WhatsApp)** `(11) 91234-5678`.
5. Clique em **Criar cliente**.

> "Tudo começa em Clientes. Aqui ficam todos os clientes do escritório. Para cadastrar um novo, clique em Novo cliente. Digite o nome (Padaria Pão Quente) e, se quiser, uma etiqueta, como 'Simples'. As etiquetas ajudam a achar e filtrar clientes depois. Agora o mais importante: o contato, a pessoa que vai receber o pedido. Preencha o nome, a Maria, o e-mail e o telefone com WhatsApp. Com o e-mail, os avisos saem sozinhos; com o telefone, você também pode chamar pelo WhatsApp. Clique em Criar cliente. Pronto, cadastrado."

**Cuidado:** não deixe o e-mail em branco; sem ele o envio automático não acontece.

---

## Cena 2 · Da lista ao pedido (1:10–1:30)

**Tela e ações**
1. Na ficha recém-criada, clique em **Voltar para clientes**. A Padaria aparece na lista.
2. Clique no nome **Padaria Pão Quente**. Abre a ficha com os dados e o contato.
3. Clique em **Nova solicitação**.

> "De volta à lista, o novo cliente já aparece. Clique nele. Aqui está a ficha, com os dados e os contatos. Para pedir documentos, é só clicar em Nova solicitação."

---

## Cena 3 · Criar o pedido e enviar o link (1:30–2:20)

**Tela e ações**
1. A tela abre com o cliente e a Maria já escolhidos. Aponte os campos **Cliente** e **Quem recebe o link**.
2. Campo **Modelo**: digite `Fechamento`. Aparecem duas opções: **Fechamento mensal** (4 itens · Meus modelos), a primeira, e **Fechamento mensal — Simples com funcionários** (8 itens, da Biblioteca). Escolha a primeira.
3. A lista mostra 3 itens com cadeado (obrigatórios) e 1 opcional marcado. Clique em **Nenhum opcional**.
4. Aponte o prazo padrão (5 dias) e a caixa **Enviar lembretes automáticos por e-mail**, ligada.
5. Clique em **Criar solicitação**.
6. Na tela de sucesso, destaque o texto "Enviamos o link por e-mail para Maria (…) agora." Clique em **Mandar também pelo WhatsApp**: abre o WhatsApp com a mensagem pronta. Mostre 3 segundos e feche a aba.

> "O cliente e a Maria já vêm escolhidos. Agora escolha o modelo, uma lista pronta de documentos. Vamos usar o Fechamento mensal, com extrato, notas fiscais e folha de pagamento. Os obrigatórios sempre vão; os opcionais, você decide. Aqui não vamos pedir nenhum. O prazo já vem do modelo, e deixe os lembretes automáticos ligados: eles cobram o cliente por você. Clique em Criar solicitação. Pronto! Repare: o link já foi enviado por e-mail para a Maria, você não precisa fazer nada. Se quiser reforçar, o botão de WhatsApp abre a conversa com a mensagem pronta."

**Cuidado:** se a tela disser "O link sai por e-mail … às 9h", você gravou fora do horário. Refaça em dia útil.

---

## Cena 4 · A Maria envia (parte dos documentos) (2:20–3:15)

**Tela e ações** (agora no celular da Maria)
1. No Mailpit, abra o e-mail **"Ana Contabilidade: documentos para enviar até …"**. Mostre o assunto e o link. Clique no link; abre a página dela na janela de celular.
2. Boas-vindas ("Bom dia/Boa tarde/Boa noite, Maria!", conforme a hora do computador): mostre o prazo e o "Como vai ser". Toque em **Próximo**, depois em **Começar**.
3. **Extrato bancário:** toque em **Escolher arquivos** (mostre também o botão **Tirar foto**), escolha `extrato-bancario.pdf`, toque em **Continuar**.
4. **Notas fiscais emitidas:** `notas-fiscais.pdf`, **Continuar**.
5. **Folha de pagamento:** não envie. Toque em **Pular por enquanto**.
6. Pare na tela "Ainda falta 1 item obrigatório".

> "Agora o outro lado: a Maria. Ela recebe um e-mail do escritório e toca no link. Sem cadastro, sem senha, sem baixar aplicativo. A página abre no celular e conversa com ela: diz quem pediu, o prazo e o que vai precisar. Ela toca em Próximo e em Começar. É um documento de cada vez, com a explicação de onde achar. Primeiro o extrato: Escolher arquivos, ou Tirar foto, se estiver no papel. Continuar. Depois as notas fiscais. E a folha de pagamento? A Maria não está com ela agora. Sem problema: Pular por enquanto. O que ela já mandou fica salvo, e ela volta depois pelo mesmo link."

---

## Cena 5 · A Ana acompanha (3:15–3:35)

**Tela e ações** (volta ao painel)
1. Menu **Solicitações**: a linha "Fechamento mensal — Padaria Pão Quente" com o status **Em andamento**.
2. Clique na solicitação. Mostre os itens (dois **Enviado**, um **Pendente**) e o cartão **Lembretes automáticos** com o primeiro passo **Enviado** e o próximo **Agendado**.

> "Do lado do escritório, a solicitação já aparece como Em andamento. Ao abrir, você vê o que chegou, o que falta e os lembretes que estão programados."

**Fora da câmera, antes da próxima cena:** no terminal, `make lembrete-agora SOLICITACAO="Pão Quente"` (com `FORCAR=1` no fim se estiver usando o relógio adiantado fora de dia útil) e espere cerca de 45 segundos o e-mail chegar ao Mailpit.

---

## Cena 6 · "Dois dias depois…" o lembrete automático (3:35–4:10)

**Tela e ações**
1. Cartela de texto com fundo liso: **"Dois dias depois…"** (2 segundos).
2. Mailpit: abra o e-mail **"Ana Contabilidade: lembrete, falta 1 item"**. Destaque, nesta ordem: a lista com só a **Folha de pagamento**, o link, e a frase **"Este é um lembrete automático do escritório Ana Contabilidade…"**.
3. Volte ao painel, na solicitação: o segundo passo dos lembretes agora está **Enviado**. Aponte o botão **Avisar o cliente do que falta**.

> "Dois dias depois, a Maria ainda não mandou a folha. E você nem precisou lembrar: o TeMandei mandou sozinho um lembrete, só com o que falta, avisando que é uma mensagem automática. Ele só sai em dia útil, em horário comercial, e para sozinho quando o cliente termina. Se quiser cobrar antes, o botão Avisar o cliente do que falta manda na hora."

---

## Cena 7 · A Maria conclui (4:10–4:30)

**Tela e ações** (celular)
1. Pelo link do e-mail, a página abre **direto no item que falta** (Folha de pagamento).
2. **Escolher arquivos** → `folha-pagamento.pdf` → **Continuar**.
3. Tela **"Obrigatórios enviados, obrigado!"**.

> "A Maria abre o mesmo link, e a página já leva direto ao que faltava. Ela envia a folha, e pronto: obrigatórios enviados, obrigado!"

---

## Cena 8 · A Ana confere, conclui e baixa o ZIP (4:30–5:25)

**Tela e ações** (painel)
1. Mailpit, caixa da Ana: e-mail **"Padaria Pão Quente terminou de enviar: …"** (3 segundos).
2. Menu **Solicitações**: o status agora é **Tudo enviado**. Clique na solicitação.
3. Abra o item **Extrato bancário** e clique em **Visualizar**: o PDF abre ali mesmo. Feche.
4. Clique em **Aceitar todos os enviados**: os itens viram **Aceito**.
5. Clique em **Concluir solicitação** (não pede confirmação). Role até o topo para mostrar o aviso "Solicitação concluída" e o selo **Concluída**.
6. Clique em **Baixar ZIP**. Abra o arquivo baixado: `Padaria Pão Quente / 2026-11 Fechamento mensal — Padaria Pão Quente /` e, dentro, `01 Extrato bancário.pdf`, `02 Notas fiscais emitidas.pdf` e `03 Folha de pagamento.pdf`.
7. Clique em **Protocolo (PDF)** e mostre a primeira página (2 segundos).

> "Você recebe um aviso por e-mail assim que ela termina. Em Solicitações, o status agora é Tudo enviado. Abra a solicitação: aqui estão os três documentos. Clique em Visualizar para conferir sem baixar nada. Se algum estiver errado, você pede a correção e o cliente refaz pelo mesmo link. Está tudo certo? Aceitar todos os enviados e depois Concluir solicitação. Para levar os arquivos ao seu sistema, Baixar ZIP: uma pasta com o nome do cliente, o mês, e cada documento numerado e com o nome certo, pronto para organizar. E o Protocolo em PDF guarda o registro de tudo: o que foi pedido, quando e o que chegou."

---

## Cena 9 · Fechamento (5:25–5:45)

**Tela:** lista de **Solicitações** com a Padaria em **Concluída**.

> "Resumindo: você cadastrou o cliente, pediu os documentos, o TeMandei cobrou sozinho, e você só conferiu e baixou. Experimente com um cliente seu."

---

## Se algo sair diferente

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Tela de sucesso diz "sai … às 9h" | Backend com relógio real, fora do horário ou fim de semana | Reiniciar com `make backend-dia-util` (ou gravar em dia útil, 8h–20h) |
| E-mail do link não chega ao Mailpit | Backend ou job parado | Conferir `make backend`; o job roda a cada 30 s |
| `make lembrete-agora` recusa | Hoje não é dia útil (o banco usa a data real) | Subir com `make backend-dia-util` e rodar com `FORCAR=1` |
| Lembrete não chega | Maria já enviou tudo, ou os lembretes estão pausados | Refazer a cena 4 pulando a folha |
| Aviso "terminou de enviar" não chega à Ana | E-mail do contador não confirmado | Rodar de novo `node e2e/seed-video.mjs` |
| Visualizar mostra o PDF em branco | Navegador sem leitor de PDF (como o Chromium headless do ensaio) | No Chrome normal abre; teste uma vez antes de gravar |
| Calendário dos lembretes mostra "hoje" num sábado e datas estranhas | Efeito do relógio adiantado (o navegador usa a data real) | Grave em dia útil, ou não dê zoom no calendário |
| Passo a passo cobre a tela | Marca de "visto" não aplicada | Rodar o comando do console (item 5) |
