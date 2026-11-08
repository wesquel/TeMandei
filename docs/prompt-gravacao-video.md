Você é o Claude Code, trabalhando no repositório `C:\Users\wesqu\OneDrive\Área de Trabalho\Contabilidade` (produto **TeMandei**, Windows 11, PowerShell + Git Bash). Sua missão: **gravar, narrar e montar o vídeo de tutorial completo** do produto, de ponta a ponta, e entregar um arquivo MP4 pronto. Tudo roda em `localhost`. Leia este prompt inteiro antes de agir.

# 0. Regras (valem o tempo todo)

- **Só localhost e só dados inventados.** Nunca use o perfil `smtp-real` nem `prod`, nunca envie e-mail para endereço real, nunca abra nem leia `.run/prod-secrets.env` nem `backend/application-secrets*.yml`. Todo e-mail local cai no Mailpit.
- **Não faça `git push`. Não faça `git commit`** (o usuário decide). Não mexa em AWS/Terraform.
- Não apague dados do usuário. `make reset-db` apaga TODO o banco local: só rode se o usuário pedir. Para regravar, crie outra conta (item A.6).
- Escreva scripts com a ferramenta Write (não com heredoc) e rode `node --check` neles antes. Prefira ferramentas dedicadas (Read/Grep/Glob) a `cat`/`grep` no shell.
- **Não invente.** Se um botão, texto ou tela for diferente do descrito aqui, **pare, registre como "TROPEÇO"** (o que esperava × o que viu, com captura de tela) e siga o resto; no relatório final liste todos. Não "conserte" o produto sem pedir.
- Responda ao usuário em português do Brasil, direto, e termine com o relatório do item 8.

# 1. Contexto e fontes de verdade

- Produto: o escritório de contabilidade pede documentos ao cliente por um link (sem login do cliente), o sistema cobra sozinho por e-mail, e o escritório confere, conclui e baixa um ZIP.
- **Roteiro e narração oficiais:** `docs/roteiro-video-tutorial.md` (leia primeiro; se divergir deste prompt, o roteiro vence na narração e este prompt vence nos detalhes técnicos).
- **Código que já funciona e percorre exatamente as mesmas 10 cenas:** `e2e/ensaio-video.mjs` (Playwright). Reaproveite seus seletores e esperas; ele passou 35/35. Rode-o uma vez no início (A.8) para provar que o ambiente está bom.
- Auxiliares: `e2e/seed-video.mjs` (cria a conta e os dados), `e2e/gerar-arquivos-video.mjs` (3 PDFs de exemplo), `tools/lembrete-agora.mjs` (antecipa o lembrete), `tools/relogio-dia-util.mjs` (calcula o relógio adiantado), `Makefile` (alvos `up`, `backend`, `backend-dia-util`, `fronts`, `lembrete-agora`).
- Endereços: painel `http://localhost:4200` · página do cliente `http://localhost:4201` (os links dos e-mails já apontam para ela) · API `http://localhost:8080` · Mailpit (caixa de entrada de teste, com API) `http://localhost:8025` (`/api/v1/...`).

# 2. Especificação do vídeo final

- **Arquivo:** `video-tutorial/temandei-tutorial.mp4` (crie a pasta; adicione `video-tutorial/` ao `.gitignore`). MP4, H.264 + AAC, **1920×1080, 30 fps**, tema **CLARO** em tudo.
- **Duração-alvo: 5 min 30 s a 5 min 45 s** (máximo aceitável 6 min 30 s).
- **Narração em português do Brasil** (voz "Microsoft Maria Desktop", item C.2), texto exatamente como no item 5.
- **Entregas extras** em `video-tutorial/`: `temandei-tutorial-sem-narracao.mp4` (mesmas imagens, sem voz, para o usuário narrar), `legendas.srt` (com os tempos reais), `narracao.txt` (texto por cena) e `relatorio.md`.
- Visual: cursor do mouse visível, com realce no clique; digitação em ritmo humano; nada de passo a passo (tour) cobrindo a tela; nenhuma barra de ferramentas do navegador (grave só o conteúdo da página); sem dados reais.
- Cartelas de texto (fundo liso claro, texto grande, 2–3 s): **abertura** ("TeMandei · Como pedir documentos ao seu cliente"), **"Dois dias depois…"** (cena 6) e **fechamento** ("Experimente com um cliente seu · temandei.com.br").

# 3. Credenciais e dados (todos de desenvolvimento, locais)

| Item | Valor |
|---|---|
| Painel do escritório (Ana) | `http://localhost:4200` · e-mail `video@temandei.local` · senha `Cafe-com-leite-2026` |
| Escritório / usuária | **Ana Contabilidade** / **Ana Souza** (administradora) |
| Conta para regravar | `video2@temandei.local`, `video3@temandei.local`… (mesma senha), criadas com `VIDEO_EMAIL=… node e2e/seed-video.mjs` |
| Cliente a cadastrar na cena 1 | **Padaria Pão Quente** · etiqueta `Simples` · contato **Maria** · e-mail `maria@paoquente.com.br` · telefone `(11) 91234-5678` |
| Modelo (já criado pelo seed) | **Fechamento mensal**: 3 obrigatórios (Extrato bancário, Notas fiscais emitidas, Folha de pagamento) + 1 opcional (Comprovantes de despesas), prazo 5 dias |
| Lista de clientes (já criada pelo seed) | 7: Clínica Sorriso, Construtora Alfa, Escola Pequeno Passo, Marcos Lima, Oficina do Zé, Restaurante Sabor Caseiro, Salão Bela Vista |
| Arquivos que a Maria envia | `e2e/video-arquivos/extrato-bancario.pdf`, `notas-fiscais.pdf`, `folha-pagamento.pdf` |

A página do cliente (Maria) não tem login: ela entra pelo link recebido por e-mail.

# 4. FASE A: ANTES de gravar (preparação, em ordem; confira cada item)

**A.1 Decidir o modo do relógio.** O sistema só envia e-mail em dia útil, das 8h às 20h (fuso de São Paulo). Rode `node tools/relogio-dia-util.mjs`:
- imprime `PT0S` (dia útil dentro do horário) → backend normal;
- imprime outra duração (ex.: `PT38H41M9S`; fim de semana, feriado ou fora do horário) → backend com **relógio adiantado** (só desenvolvimento).

**A.2 Subir a infraestrutura.** `make up` (Postgres, Mailpit, gateway no Docker; confirme com `docker ps`).

**A.3 Subir o backend, sempre em segundo plano, com cadastro aberto** (o seed cria contas). Antes, **encerre qualquer backend antigo na porta 8080**: o `tools/free-port.mjs` não enxerga processo que escuta só em IPv6 (`::`). Verifique com PowerShell `Get-NetTCPConnection -LocalPort 8080` e, se houver dono, `Stop-Process -Id <PID> -Force` (e o `java` do Maven que o iniciou).
- Dia útil no horário: `(TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE=false make backend > .run/backend-video.log 2>&1 &)`
- Caso contrário: `(TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE=false make backend-dia-util > .run/backend-video.log 2>&1 &)` e confirme no log a linha `RELOGIO ADIANTADO`.
- **Espere pela linha `Started TeMandeiApplication` no log** (não confie em `curl` na porta: pode ser o backend antigo). Se aparecer `APPLICATION FAILED`/`Port 8080 was already in use`, volte ao início deste item.

**A.4 Subir os fronts.** `make fronts` (painel 4200, cliente 4201, landing 4300). Confirme que `http://localhost:4200` e `http://localhost:4201` respondem.

**A.5 Conta e dados.** `node e2e/seed-video.mjs` → "Conta do vídeo pronta: 7 clientes e o modelo…". É idempotente (se já existe, diz "já tem clientes"; se a conta já tiver a Padaria ou solicitações de uma gravação anterior, use a A.6). `node e2e/gerar-arquivos-video.mjs` → 3 PDFs.

**A.6 Regravação (quando a conta já foi usada).** Use outra conta: `VIDEO_EMAIL=video2@temandei.local node e2e/seed-video.mjs` (incremente o número) e grave com esse e-mail.

**A.7 Limpar o Mailpit** para só existirem os e-mails do vídeo: `DELETE http://localhost:8025/api/v1/messages` (em Node: `fetch(url, {method:'DELETE'})`).

**A.8 Ensaio de prova.** `node e2e/ensaio-video.mjs` deve terminar com `35/35 passos`. Ele usa conta descartável e não suja a do vídeo, mas **mande limpar o Mailpit de novo (A.7)** depois dele. Se algo falhar, pare e reporte.

**A.9 Preparar ferramentas de montagem.** `ffmpeg`/`ffprobe` estão em `C:\ffmpeg\bin` (já no PATH; confirme com `ffmpeg -version`). Voz: `Microsoft Maria Desktop` (pt-BR, Windows SAPI). Playwright: `e2e/node_modules/playwright` (use `import` a partir de dentro de `e2e/`, ou `createRequire`).

# 5. FASE B: DURANTE (gravação)

## B.0 Técnica obrigatória

1. **Narração primeiro.** Gere o áudio de cada cena (C.2) **antes** de gravar e meça a duração (`ffprobe`). Cada cena de vídeo deve durar **no mínimo `duração do áudio + 0,6 s`**: ajuste as pausas (`waitForTimeout`) das ações para a imagem acompanhar a fala (o que a voz cita aparece na tela no momento certo).
2. **Uma gravação por cena** (clipes curtos são mais fáceis de refazer): `browser.newContext({ recordVideo: { dir, size: {width:1920,height:1080} }, viewport: {width:1920,height:1080}, colorScheme: 'light', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', storageState })`. Faça o login uma vez (cena 0) e reaproveite o `storageState` nas demais. Feche o contexto para finalizar o `.webm`. **Painel:** viewport 1920×1080 com `deviceScaleFactor` 1 e zoom da página 110–125% (`document.body.style.zoom`/`page.addStyleTag`) para o texto ficar legível.
3. **Tema claro nas duas origens** (o app guarda em `localStorage['temandei-tema']`; sem isso segue o tema do computador, que é escuro): em cada contexto, `addInitScript(() => { try { localStorage.setItem('temandei-tema','light'); } catch {} })`. Origens diferentes (4200 e 4201) → o script roda em ambas. Confira nas capturas que nenhuma tela ficou escura (o Mailpit também deve estar claro; use o seletor de tema dele se preciso).
4. **Passos a passo (tours) desligados:** no mesmo `addInitScript`, `for (const id of ['clientes-lista','cliente-novo','cliente-editar','solicitacao-nova','solicitacoes-lista','solicitacao','hoje']) localStorage.setItem('temandei.tour.'+id,'1')`. Cheque que `app-tour .tour__balao` nunca aparece.
5. **Cursor visível** (o vídeo do Playwright não grava o mouse): injete com `addInitScript` um `<div>` fixo (círculo ~22 px, cor de destaque, `pointer-events:none`, `z-index` máximo) que segue `mousemove`, e uma animação de "pulso" no `mousedown`. Para mover o mouse até um elemento antes de clicar: `box = await el.boundingBox(); await page.mouse.move(x, y, {steps: 25})`, pausa de 250–400 ms, depois clique. Digite com `locator.pressSequentially(texto, {delay: 70})`.
6. **Celular da Maria (cenas 4 e 7):** contexto separado com `...devices['iPhone 12 Pro']` mas **`viewport: {width: 390, height: 844}` obrigatório** (com altura menor a página esconde o "Como vai ser"), `colorScheme: 'light'`, gravação em 390×844. Na montagem (C.3) ele aparece centralizado sobre fundo claro, com moldura de aparelho simples.
7. **Ritmo no celular:** a página troca de etapa deslizando (~0,5 s). Espere ~800 ms após cada toque antes da próxima ação ou captura.
8. **Seletores que funcionam (ver `e2e/ensaio-video.mjs`):** painel `#email`, `#senha`, `getByRole('link',{name:'Clientes',exact:true})`, `getByLabel('Nome do cliente' | 'Etiquetas' | 'Nome do contato' | 'E-mail' | 'Telefone (WhatsApp)')`, `getByRole('button',{name:'Criar cliente'})`, `getByRole('link',{name:'Voltar para clientes'})`, `getByRole('link',{name:'Nova solicitação'})`, `#modelo` + `.combo__option` com texto `Fechamento mensal`, `getByRole('button',{name:'Nenhum opcional'})`, `getByRole('button',{name:'Criar solicitação'})`, `[data-envio]`, `getByRole('link',{name:'Mandar também pelo WhatsApp'})`, `getByRole('link',{name:'Ver solicitação'})`. Cliente: `.track__panel--on`, `.actions-bar` com `getByRole('button',{name, exact:true})` (Próximo, Começar, Continuar, Pular por enquanto), arquivo em `input[type="file"]:not([capture])` com `setInputFiles`. Atenção: o CSS escreve alguns títulos em maiúsculas (`COMO VAI SER`): compare sem diferenciar caixa.

## B.1 As cenas (ações exatas + narração + duração mínima)

Os textos entre aspas são a **narração oficial**: use-os literalmente na voz e nas legendas.

**Cena 0 · Abertura (≥ 20 s).** Cartela de abertura (3 s), depois o painel em **Início** logado como Ana, menu lateral à vista.
> "Oi! Neste vídeo você vai ver, em menos de cinco minutos, como pedir documentos a um cliente pelo TeMandei: sem WhatsApp perdido e sem planilha. Vamos acompanhar a Ana, de um escritório pequeno, pedindo o fechamento do mês da Padaria Pão Quente."

**Cena 1 · Cadastrar o cliente (≥ 50 s).** Menu **Clientes** (lista com 7 clientes, 2 s) → **Novo cliente** → nome `Padaria Pão Quente` → Etiquetas `Simples` + Enter → em *Primeiro contato*: nome `Maria`, e-mail `maria@paoquente.com.br`, telefone `(11) 91234-5678` → **Criar cliente** (abre a ficha com "Cliente criado com o contato.").
> "Tudo começa em Clientes. Aqui ficam todos os clientes do escritório. Para cadastrar um novo, clique em Novo cliente. Digite o nome (Padaria Pão Quente) e, se quiser, uma etiqueta, como 'Simples'. As etiquetas ajudam a achar e filtrar clientes depois. Agora o mais importante: o contato, a pessoa que vai receber o pedido. Preencha o nome, a Maria, o e-mail e o telefone com WhatsApp. Com o e-mail, os avisos saem sozinhos; com o telefone, você também pode chamar pelo WhatsApp. Clique em Criar cliente. Pronto, cadastrado."

**Cena 2 · Da lista ao pedido (≥ 20 s).** **Voltar para clientes** (a lista agora tem 8; a Padaria aparece) → clique no nome **Padaria Pão Quente** (ficha) → **Nova solicitação**.
> "De volta à lista, o novo cliente já aparece. Clique nele. Aqui está a ficha, com os dados e os contatos. Para pedir documentos, é só clicar em Nova solicitação."

**Cena 3 · Criar o pedido e enviar o link (≥ 50 s).** A tela abre com **Cliente** e **Quem recebe o link** (Maria) já escolhidos: mova o mouse sobre eles → campo **Modelo**: digite `Fechamento` (aparecem 2 opções; escolha a **primeira**, "Fechamento mensal · 4 itens · Meus modelos"; a outra é da Biblioteca) → mostre os 3 itens com cadeado e o opcional → **Nenhum opcional** → aponte "Prazo padrão deste modelo: 5 dias." e a caixa "Enviar lembretes automáticos por e-mail" marcada → **Criar solicitação** → na tela de sucesso, destaque o texto **"Enviamos o link por e-mail para Maria (…) agora."** (o `[data-envio]` deve valer `agora`; se disser "sai … às 9h", o relógio está errado: volte à fase A) → clique em **Mandar também pelo WhatsApp** (abre `wa.me`; mostre ~3 s e **feche essa aba**; não é preciso estar logado no WhatsApp) → **Ver solicitação**.
> "O cliente e a Maria já vêm escolhidos. Agora escolha o modelo, uma lista pronta de documentos. Vamos usar o Fechamento mensal, com extrato, notas fiscais e folha de pagamento. Os obrigatórios sempre vão; os opcionais, você decide. Aqui não vamos pedir nenhum. O prazo já vem do modelo, e deixe os lembretes automáticos ligados: eles cobram o cliente por você. Clique em Criar solicitação. Pronto! Repare: o link já foi enviado por e-mail para a Maria, você não precisa fazer nada. Se quiser reforçar, o botão de WhatsApp abre a conversa com a mensagem pronta."

**Cena 4 · A Maria envia parte dos documentos (≥ 55 s).** O e-mail do link sai em até ~30 s (job a cada 30 s): **espere por ele via API do Mailpit** (`/api/v1/search?query=to:maria@paoquente.com.br`, assunto `Ana Contabilidade: documentos para enviar até …`). Grave primeiro uns 8–10 s do **Mailpit** (desktop): lista → abrir o e-mail → destaque assunto, a frase "mensagem automática do escritório Ana Contabilidade" e o link. Extraia o link (`https?://\S+/r/[\w-]+`). Depois, no **celular** (390×844): abra o link → boas-vindas (cumprimenta "Bom dia/Boa tarde/Boa noite, Maria!"; mostre o prazo e o "Como vai ser") → **Próximo** → **Começar** → *Extrato bancário*: mostre os botões "Escolher arquivos" e "Tirar foto", envie `extrato-bancario.pdf`, **Continuar** → *Notas fiscais emitidas*: `notas-fiscais.pdf`, **Continuar** → *Folha de pagamento*: **não envie**, toque **Pular por enquanto** → pare na tela "Ainda falta 1 item obrigatório" (2 s).
> "Agora o outro lado: a Maria. Ela recebe um e-mail do escritório e toca no link. Sem cadastro, sem senha, sem baixar aplicativo. A página abre no celular e conversa com ela: diz quem pediu, o prazo e o que vai precisar. Ela toca em Próximo e em Começar. É um documento de cada vez, com a explicação de onde achar. Primeiro o extrato: Escolher arquivos, ou Tirar foto, se estiver no papel. Continuar. Depois as notas fiscais. E a folha de pagamento? A Maria não está com ela agora. Sem problema: Pular por enquanto. O que ela já mandou fica salvo, e ela volta depois pelo mesmo link."

**Cena 5 · A Ana acompanha (≥ 20 s).** Painel: menu **Solicitações** → linha "Fechamento mensal — Padaria Pão Quente" com o selo **Em andamento** → abrir a solicitação → mostrar os itens (2 **Enviado**, 1 **Pendente**) e o cartão **Lembretes automáticos** (um passo **Enviado**, o próximo **Agendado**). Não leia em voz alta o "2/3 itens obrigatórios prontos" (conta os enviados, não os aceitos).
> "Do lado do escritório, a solicitação já aparece como Em andamento. Ao abrir, você vê o que chegou, o que falta e os lembretes que estão programados."
**Fora da câmera, logo após a cena 5:** `make lembrete-agora SOLICITACAO="Pão Quente"` (acrescente `FORCAR=1` se estiver no relógio adiantado); espere até 45 s o e-mail "…: lembrete, falta 1 item" chegar ao Mailpit (confira por API).

**Cena 6 · "Dois dias depois…" (≥ 35 s).** Cartela **"Dois dias depois…"** (2–3 s) → **Mailpit**: abra "Ana Contabilidade: lembrete, falta 1 item" e destaque, nesta ordem, a lista só com **Folha de pagamento**, o link e a frase **"Este é um lembrete automático do escritório Ana Contabilidade…"** → volte ao painel, solicitação aberta, recarregue: o segundo passo dos lembretes está **Enviado** → aponte o botão **Avisar o cliente do que falta**. (No relógio adiantado o calendário mostra "hoje" como sábado: não dê zoom nele.)
> "Dois dias depois, a Maria ainda não mandou a folha. E você nem precisou lembrar: o TeMandei mandou sozinho um lembrete, só com o que falta, avisando que é uma mensagem automática. Ele só sai em dia útil, em horário comercial, e para sozinho quando o cliente termina. Se quiser cobrar antes, o botão Avisar o cliente do que falta manda na hora."

**Cena 7 · A Maria conclui (≥ 20 s).** No celular, abra de novo o **mesmo link** (do lembrete): a página abre **direto na Folha de pagamento** → **Escolher arquivos** → `folha-pagamento.pdf` → **Continuar** → tela "Obrigatórios enviados, obrigado!" (2 s).
> "A Maria abre o mesmo link, e a página já leva direto ao que faltava. Ela envia a folha, e pronto: obrigatórios enviados, obrigado!"

**Cena 8 · A Ana confere, conclui e baixa o ZIP (≥ 55 s).** **Mailpit** da Ana (`video@temandei.local`): e-mail "Padaria Pão Quente terminou de enviar: …" (3 s) → painel **Solicitações**: selo **Tudo enviado** → abrir a solicitação → expandir **Extrato bancário** → **Visualizar** (o PDF abre na própria tela; ~3 s; **Escape** fecha) → **Aceitar todos os enviados** (3 itens viram **Aceito**) → **Concluir solicitação** (**não pede confirmação**; role até o topo para mostrar o aviso "Solicitação concluída." e o selo **Concluída**) → **Baixar ZIP** → mostre o conteúdo do ZIP (ver B.2) → **Protocolo (PDF)** (2 s, ver B.2).
> "Você recebe um aviso por e-mail assim que ela termina. Em Solicitações, o status agora é Tudo enviado. Abra a solicitação: aqui estão os três documentos. Clique em Visualizar para conferir sem baixar nada. Se algum estiver errado, você pede a correção e o cliente refaz pelo mesmo link. Está tudo certo? Aceitar todos os enviados e depois Concluir solicitação. Para levar os arquivos ao seu sistema, Baixar ZIP: uma pasta com o nome do cliente, o mês, e cada documento numerado e com o nome certo, pronto para organizar. E o Protocolo em PDF guarda o registro de tudo: o que foi pedido, quando e o que chegou."

**Cena 9 · Fechamento (≥ 20 s).** Painel em **Solicitações** com a Padaria em **Concluída** (a lista); depois a cartela de fechamento.
> "Resumindo: você cadastrou o cliente, pediu os documentos, o TeMandei cobrou sozinho, e você só conferiu e baixou. Experimente com um cliente seu."

## B.2 Mostrar ZIP e PDFs que o navegador não exibe

- **ZIP:** o Playwright baixa o arquivo (`waitForEvent('download')`, `saveAs`). Leia os nomes do diretório central (a função `nomesDoZip` do `ensaio-video.mjs` serve) e gere uma **página HTML local** (`file://` ou servida por `http`), clara, no estilo de um explorador de arquivos, com a árvore real: `Padaria Pão Quente/` → `2026-11 Fechamento mensal — Padaria Pão Quente/` → `01 Extrato bancário.pdf`, `02 Notas fiscais emitidas.pdf`, `03 Folha de pagamento.pdf` (use os nomes lidos do ZIP, não digitados). Navegue para essa página na gravação e fale a frase do ZIP enquanto ela aparece.
- **Visualizar (PDF no diálogo) e Protocolo (PDF):** o Chromium *headless* não tem leitor de PDF (aparece branco). **Teste primeiro em modo com janela** (`chromium.launch({ headless: false })` ou `channel: 'chrome'`) e veja se o PDF aparece na gravação. Se ainda sair branco: no Visualizar, grave o diálogo mesmo assim por 2 s e **insira por cima uma imagem** do PDF (renderize a primeira página com o Chrome em modo janela e capture, ou `pdftoppm`/outra ferramenta se existir); no Protocolo, mostre o botão sendo clicado e depois uma captura da primeira página. Registre no relatório o que foi usado.

# 6. FASE C: DEPOIS (montagem, verificação, entrega)

**C.1 Organização.** Pasta de trabalho `video-tutorial/trabalho/` (clipes `.webm`, áudios `.wav`, capturas). Nome por cena: `cena0.webm`, `cena0.wav`…

**C.2 Narração (Windows SAPI, pt-BR).** Para cada cena, um `.wav`:
```powershell
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('Microsoft Maria Desktop'); $s.Rate = 0; $s.Volume = 100
$s.SetOutputToWaveFile('C:\caminho\cena1.wav'); $s.Speak($texto); $s.Dispose()
```
Passe o texto por arquivo UTF-8 (não pela linha de comando) para preservar acentos. Se a voz soar apressada, use `$s.Rate = -1`. Meça cada `.wav` com `ffprobe -v error -show_entries format=duration -of csv=p=0`.

**C.3 Montagem com ffmpeg.**
1. Normalize cada clipe de painel para 1920×1080/30 fps (`scale`, `pad`, `fps=30`).
2. **Cenas 4 e 7 (celular):** componha o clipe 390×844 sobre fundo claro 1920×1080 (cor `#F4F5FA`), escalado a ~980 px de altura, centralizado, com moldura arredondada simples (uma imagem PNG de moldura gerada por script, ou `drawbox`/`pad` com cantos). Os trechos de Mailpit dessas cenas ficam em tela cheia antes/depois do celular.
3. **Segure o último quadro** (`tpad=stop_mode=clone:stop_duration=N`) quando o áudio for mais longo que a imagem; **corte/acelere levemente** (≤ 1,25×) trechos de espera longos (por exemplo, aguardar o e-mail chegar) para o vídeo não ter tempo morto.
4. Cartelas (abertura, "Dois dias depois…", fechamento): gere PNGs claros (HTML renderizado pelo Playwright em 1920×1080 serve) e transforme em clipes de 2–3 s (`-loop 1 -t 3`), com fade de 0,3 s.
5. Mixe o áudio de cada cena (começa ~0,3 s após o início da cena), concatene tudo (`concat` com re-codificação para evitar dessincronia) e normalize o volume (`loudnorm`).
6. Gere o `legendas.srt` com os tempos reais (início de cada cena + posição das frases; uma legenda por frase) e o `temandei-tutorial-sem-narracao.mp4` (mesmo vídeo, sem o áudio de voz).

**C.4 Verificação (obrigatória; não entregue sem isto).**
- Duração total dentro de 5:30–6:30; `ffprobe` confirma 1920×1080, 30 fps, H.264 + AAC.
- Extraia **um quadro por cena** (`ffmpeg -ss <t> -frames:v 1`) e **olhe cada um** (Read em imagens): tema claro, nenhum passo a passo (tour) na tela, texto legível, cursor visível, celular nítido, sem tela de erro, sem endereço de e-mail estranho (o e-mail da Maria deve ser `maria@paoquente.com.br`).
- Cada cena tem imagem durante toda a fala; nenhuma fala corta no meio; sem silêncio maior que 2,5 s fora das cartelas.
- Os textos da narração estão idênticos ao item B.1.

**C.5 Entrega e limpeza.**
- Arquivos finais em `video-tutorial/` (item 2). Mantenha `trabalho/` (para refazer cenas) mas fora do git.
- **Deixe o ambiente como encontrou:** se você subiu o backend, avise que ele continua rodando (e em qual modo); não encerre o Docker. Se usou relógio adiantado, avise que a aplicação "acha" que é outro dia até reiniciar com `make backend`.
- Não faça commit nem push. Só altere no repositório: `.gitignore` (adicionar `video-tutorial/`) e, se precisar, scripts novos em `e2e/` ou `tools/` (ex.: `e2e/gravar-video.mjs`).

# 7. Armadilhas conhecidas (já tropeçamos nelas)

1. Backend antigo na 8080 escutando só em IPv6: o `free-port` não o vê → "Port 8080 was already in use". Mate o PID pelo PowerShell.
2. Não confie em `curl` como prova de "subiu"; confie na linha `Started TeMandeiApplication` do log do processo novo.
3. Depois de **reiniciar o backend, faça login de novo** (sessões antigas podem expirar com o relógio adiantado).
4. No relógio adiantado, `tools/lembrete-agora.mjs` recusa em fim de semana (usa o dia real do banco): passe `--mesmo-assim` (no `make`: `FORCAR=1`).
5. Mailpit acumula e-mails de gravações anteriores: limpe (A.7) e **sempre procure por destinatário + assunto** nas esperas.
6. Em `.track__panel--on`, o título do item não é `h1`: espere por qualquer `heading`. CSS deixa rótulos em maiúsculas.
7. Playwright com preset "iPhone 12 Pro" usa altura 664: force `390×844`.
8. A tela de sucesso do pedido só diz "Enviamos … agora" em dia útil/horário (ou no relógio adiantado). Fora disso diz "sai … às 9h" e o e-mail do link não chega a tempo.
9. O botão **Concluir solicitação** não pede confirmação. O ZIP é gerado em streaming; o download acontece pelo evento `download`.
10. Texto em `Visualizar` com PDF em branco = limitação do navegador sem leitor de PDF, não defeito do arquivo (veja B.2).

# 8. Relatório final (formato obrigatório)

Responda ao usuário, em português, com: **Feito** (arquivos gerados com caminho completo, duração, resolução, tamanho) · **Falta você** (passos numerados, com comando e valor de exemplo, por exemplo: "1. Assistir `video-tutorial/temandei-tutorial.mp4` e dizer qual cena regravar: `regravar a cena 3`") · **Falta eu** · **Pode esperar** · **Tropeços encontrados** (cada um com cena, esperado × visto, e o que fez para contornar) · **Estado do ambiente** (qual backend está rodando, em que modo de relógio, conta usada). Seja franco sobre o que não conseguiu verificar (por exemplo, se o PDF não renderizou).


---

# ADENDO · Direção de arte (vale sobre aparência e montagem)

Este adendo **muda a aparência** do vídeo, não o roteiro. As regras do item 0, a narração do item B.1, as credenciais, a fase A e o relatório do item 8 continuam valendo sem alteração. Onde este adendo e o prompt divergirem sobre **aparência ou montagem**, vale o adendo. **Duração-alvo com o adendo: 5 min 35 s a 5 min 55 s** (as transições somam cerca de 5 s; máximo aceitável 6 min 30 s).

**PRÉ-CONDIÇÃO (verifique antes de tudo):** a pasta `e2e/video-estilo/` (com `estilo.mjs`, `mao.svg.mjs`, `tema.json`, `demo.mjs`, `LEIAME.md`) tem de existir. Se **não existir**, não invente o kit nem grave: avise o usuário e pergunte se quer a versão simples (sem este adendo, só com o prompt principal).

## D.0 Referências e limite

A linguagem visual segue três vídeos que o usuário enviou como referência. Nenhum quadro, trecho ou logotipo deles entra no vídeo; tudo é recriado pelo kit `e2e/video-estilo/`. Se você estiver com os arquivos de referência no disco, **não os use como fonte de imagem**.

| Referência | O que vem dela | Onde aplicar |
|---|---|---|
| Zelios (fintech) | Título digitado com cursor; palavras que surgem saindo do desfoque; câmera que se aproxima do botão no clique; janelas flutuando com sombra sobre fundo claro com brilhos; seta de cursor com anel no clique | Cartelas, todas as cenas de painel e de Mailpit |
| Ronas IT (site de agência) | Rolagem suave e contínua; itens que se expandem com calma; nada de cortes bruscos | Cena 1 (lista), cena 8 (expandir Extrato bancário), rolagens em geral |
| Wellio (healthtech) | Mão segurando o celular; aparelho que entra subindo pela base; leve balanço; pílula de vidro com subtítulo | **Somente** nas partes de celular das cenas 4 e 7 (a Maria) |

## D.1 Instalação do kit

1. A pasta `e2e/video-estilo/` usa o Playwright de `e2e/node_modules` e o ffmpeg do PATH.
2. Acrescente ao `.gitignore`: `e2e/video-estilo/.cache/` e `e2e/video-estilo/demo-saida/` (além de `video-tutorial/`, que já está).
3. Rode `node --check e2e/video-estilo/estilo.mjs` e depois a prova: `cd e2e && node video-estilo/demo.mjs`. Deve imprimir `Prévia: …previa-estilo.mp4 ~20 s`. O kit foi feito num ambiente Linux e nunca rodou nesta máquina Windows: se falhar (caminhos, fontes, ffmpeg), conserte só o que for necessário dentro de `e2e/video-estilo/` e registre; se não conseguir, pare e reporte como TROPEÇO.

## D.2 Cores e marca reais (já levantadas; grave em `tema.json` antes de gravar)

O `tema.json` do kit vem com cores provisórias. Use estas, lidas do design system em `frontend/shared/design/anil/tokens.css` (tema **claro**):

| Chave do tema | Valor | Origem |
|---|---|---|
| `fundo` | `#F4F5FA` | `--bg` |
| `cartao` / janela | `#FFFFFF` | `--surface` |
| `cartao2` | `#EEF0F7` | `--surface-2` |
| `fundoMarca` | `#E8EAFB` | `--surface-brand` |
| `borda` | `#E1E4EE` | `--border` |
| `texto` | `#1F2133` | `--text` (ink-850) |
| `textoSuave` | `#565A74` | `--text-muted` |
| `primaria` | `#0013B7` | `--primary` (blue-600) |
| `primariaHover` | `#1B2585` | `--primary-hover` |
| `destaque` / brilho | `#E6E8FB` | `--primary-soft` |
| `sucesso` | `#0B7A48` | `--success` |
| `alerta` | `#9A5B00` | `--warning` |
| `perigo` | `#C42B3A` | `--danger` |
| `info` | `#0A63B8` | `--info` |

Fonte do painel: **Roboto** (mono: Roboto Mono). **Marca:** símbolo em `frontend/projects/office-app/public/icon.svg` (use `../frontend/projects/office-app/public/icon.svg` em `logoSvg`, relativo a `e2e/`); o nome "TeMandei" usa **Plus Jakarta Sans ExtraBold**, com "Te" em `#0013B7` e "Mandei" em `#1F2133` (logomarca V1; referência em `frontend/shared/design/anil/brand.css`). Rode `node video-estilo/estilo.mjs imagens` para regerar as imagens com o tema novo.

## D.3 Mudanças na gravação (fase B)

**B.0.5 (cursor), substitui o cursor feito à mão.** No contexto do painel e do Mailpit, use `context.addInitScript(cursorInit())` importado de `./video-estilo/estilo.mjs`. Continue movendo o mouse com `steps: 25` e pausa de 250–400 ms antes do clique: o anel aparece sozinho no clique.

**B.0.6 (celular).** No contexto do celular use `context.addInitScript(toqueInit())` (mostra um círculo de toque; funciona com `click` e `tap`). Mantenha `viewport: {width: 390, height: 844}` e a gravação em 390×844.

**Zooms ("câmera").** Em cada contexto, logo após `context.newPage()`:
```js
import { marcador } from './video-estilo/estilo.mjs';
const m = marcador('../video-tutorial/trabalho/zooms-cena3.json'); m.iniciar();
// … no momento em que a narração cita o elemento:
await m.zoom(page.locator('[data-envio]'), 2.8); await page.waitForTimeout(2800);
// … ao fechar a cena:
m.salvar();
```
A câmera começa a se aproximar 0,7 s antes do momento marcado e volta 0,7 s depois do fim. Regras: no máximo 4 zooms por cena; nunca durante digitação longa; nunca em dois elementos com menos de 1,5 s entre eles; o zoom máximo é 1,8× no painel e 1,6× no celular (o kit já limita). Se você usar `zoom` de página (110–125%), confira no quadro extraído (C.4) que o enquadramento caiu no elemento certo; se não caiu, ajuste o JSON à mão.

Momentos sugeridos (amarre ao trecho da narração entre parênteses):

| Cena | Elemento | Narração |
|---|---|---|
| 1 | botão **Novo cliente** | "clique em Novo cliente" |
| 1 | bloco **Primeiro contato** | "o contato, a pessoa que vai receber o pedido" |
| 3 | lista de opções do **Modelo** | "escolha o modelo" |
| 3 | "Prazo padrão…" + caixa de lembretes | "deixe os lembretes automáticos ligados" |
| 3 | `[data-envio]` (texto "Enviamos o link…") | "o link já foi enviado por e-mail para a Maria" |
| 4 (celular) | bloco **Como vai ser** | "o prazo e o que vai precisar" |
| 4 (celular) | botões **Escolher arquivos** / **Tirar foto** | "Escolher arquivos, ou Tirar foto" |
| 5 | cartão **Lembretes automáticos** | "os lembretes que estão programados" |
| 6 (Mailpit) | lista com **Folha de pagamento** | "só com o que falta" |
| 6 | botão **Avisar o cliente do que falta** | "manda na hora" |
| 8 | selo **Tudo enviado** | "o status agora é Tudo enviado" |
| 8 | selo **Concluída** + aviso | depois de "Concluir solicitação" |

**Rolagem (estilo Ronas IT).** Quando precisar rolar, use `page.mouse.wheel(0, 120)` repetido com pausas de 40 ms (ou `scrollIntoView({behavior:'smooth', block:'center'})` e espera de 900 ms). Nunca pule direto.

## D.4 Mudanças na montagem (fase C.3)

Os passos 1, 2 e 4 do C.3 passam a ser feitos pelo kit (rode de dentro de `e2e/`):

```bash
# cartelas (substituem as cartelas de fundo liso)
node video-estilo/estilo.mjs cartela --tipo abertura   --titulo "Como pedir documentos ao seu cliente" --sub "Passo a passo em 5 minutos" --saida ../video-tutorial/trabalho/cartela-abertura.mp4
node video-estilo/estilo.mjs cartela --tipo intervalo  --titulo "Dois dias depois…" --saida ../video-tutorial/trabalho/cartela-intervalo.mp4
node video-estilo/estilo.mjs cartela --tipo fechamento --titulo "Experimente com um cliente seu" --sub "temandei.com.br" --saida ../video-tutorial/trabalho/cartela-fechamento.mp4

# cenas de painel e de Mailpit (janela flutuante + câmera)
node video-estilo/estilo.mjs painel  --entrada ../video-tutorial/trabalho/cena1.webm --zooms ../video-tutorial/trabalho/zooms-cena1.json --min 51.0 --saida ../video-tutorial/trabalho/cena1.mp4

# partes de celular das cenas 4 e 7 (mão segurando o aparelho)
node video-estilo/estilo.mjs celular --entrada ../video-tutorial/trabalho/cena4-cel.webm --zooms ../video-tutorial/trabalho/zooms-cena4-cel.json --saida ../video-tutorial/trabalho/cena4-cel.mp4
```

- `--min` = duração do áudio da cena + 0,6 s + 0,4 s (os 0,4 s compensam a transição). O kit segura o último quadro até esse tempo.
- **Cena 4** = `painel` (trecho do Mailpit) + `celular` (trecho da Maria), unidos por transição. **Cena 7** = só `celular`. A mão entra subindo no começo de cada trecho de celular; não corte esse 1 s inicial.
- O "Mailpit" das cenas 6 e 8 e a página do ZIP (B.2) também passam por `painel`.
- **Transições:** entre todos os clipes, `xfade=transition=fade:duration=0.4` (veja a montagem no fim de `demo.mjs`). Cada transição encurta o total em 0,4 s: calcule o início real de cada cena na linha do tempo final e use **esses** tempos para posicionar a narração (0,3 s após o início da cena) e para o `legendas.srt`.
- O restante do C.3 (passos 3, 5 e 6: segurar quadro, mixagem com `loudnorm`, SRT, versão sem narração) continua igual.

## D.5 Verificação extra (soma ao C.4)

Além dos quadros por cena, extraia e **olhe**:
1. O meio de cada zoom: o elemento citado na narração está inteiro, centralizado e nítido.
2. Um quadro de celular nas cenas 4 e 7: a tela inteira visível, o polegar não cobre nenhum botão, o círculo de toque aparece nos toques.
3. As três cartelas no meio da animação e no fim: texto completo, sem quebra de linha estranha, cores do tema real.
4. Uma transição de cada tipo (painel→celular, celular→cartela): sem quadro preto nem salto.
5. Nenhum quadro, logotipo ou marca dágua dos vídeos de referência.

No relatório (item 8), acrescente em **Feito** uma linha "Estilo: kit e2e/video-estilo (tema: real)", e liste em **Tropeços** qualquer zoom que precisou de ajuste manual.
