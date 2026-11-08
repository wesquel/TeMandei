# ADENDO AO PROMPT DO VÍDEO · Direção de arte (cole no fim do prompt principal)

Este adendo **muda a aparência** do vídeo, não o roteiro. As regras do item 0, a narração do item B.1, as credenciais, a fase A e o relatório do item 8 continuam valendo sem alteração. Onde este adendo e o prompt divergirem sobre **aparência ou montagem**, vale o adendo.

## D.0 Referências e limite

A linguagem visual segue três vídeos que o usuário enviou como referência. Nenhum quadro, trecho ou logotipo deles entra no vídeo; tudo é recriado pelo kit `e2e/video-estilo/`. Se você estiver com os arquivos de referência no disco, **não os use como fonte de imagem**.

| Referência | O que vem dela | Onde aplicar |
|---|---|---|
| Zelios (fintech) | Título digitado com cursor; palavras que surgem saindo do desfoque; câmera que se aproxima do botão no clique; janelas flutuando com sombra sobre fundo claro com brilhos; seta de cursor com anel no clique | Cartelas, todas as cenas de painel e de Mailpit |
| Ronas IT (site de agência) | Rolagem suave e contínua; itens que se expandem com calma; nada de cortes bruscos | Cena 1 (lista), cena 8 (expandir Extrato bancário), rolagens em geral |
| Wellio (healthtech) | Mão segurando o celular; aparelho que entra subindo pela base; leve balanço; pílula de vidro com subtítulo | **Somente** nas partes de celular das cenas 4 e 7 (a Maria) |

## D.1 Instalação do kit

1. A pasta `e2e/video-estilo/` traz `estilo.mjs`, `mao.svg.mjs`, `tema.json`, `demo.mjs` e `LEIAME.md`. Ela usa o Playwright de `e2e/node_modules` e o ffmpeg do PATH.
2. Acrescente ao `.gitignore`: `e2e/video-estilo/.cache/` e `e2e/video-estilo/demo-saida/` (além de `video-tutorial/`).
3. Rode `node --check e2e/video-estilo/estilo.mjs` e depois a prova: `cd e2e && node video-estilo/demo.mjs`. Deve imprimir `Prévia: …previa-estilo.mp4 ~20 s`. Se falhar, pare e reporte como TROPEÇO.

## D.2 Cores e marca reais (antes de gravar)

`tema.json` vem com cores provisórias. Procure no front do painel (Grep por `--cor`, `--primary`, `primaria`, `accent`, `destaque` em arquivos `.scss`/`.css`) a cor primária, a de destaque e o fundo claro, e grave-as em `tema.json` (`primaria`, `destaque`, `fundo`, `texto`). Se houver um logotipo SVG do TeMandei no repositório, coloque o caminho em `logoSvg` (relativo a `e2e/`). Se não achar algum desses, mantenha o provisório e registre no relatório (não é TROPEÇO, é "Pode esperar"). Rode `node video-estilo/estilo.mjs imagens` para regerar as imagens com o tema novo.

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
5. Nenhum quadro, logotipo ou marca d'água dos vídeos de referência.

No relatório (item 8), acrescente em **Feito** uma linha "Estilo: kit e2e/video-estilo (tema: real/provisório)", e liste em **Tropeços** qualquer zoom que precisou de ajuste manual.
