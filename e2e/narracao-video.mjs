/*
 * Narração oficial do vídeo de tutorial (texto idêntico ao de docs/prompt-gravacao-video.md, item B.1), dividida em frases.
 * Cada "clipe" é um trecho contínuo de imagem; a voz de cada frase é gerada separada (Windows SAPI, "Microsoft Maria Desktop")
 * para que a gravação possa casar cada ação com o instante exato em que a frase é falada.
 *
 * Uso:  node e2e/narracao-video.mjs      → gera video-tutorial/trabalho/voz/*.wav e video-tutorial/trabalho/duracoes.json
 *       (voz sintética do Windows; a versão final usa a voz humanizada: veja e2e/cortar-narracao.mjs, que gera os mesmos arquivos)
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TRABALHO = join(raiz, 'video-tutorial', 'trabalho');
export const VOZ = join(TRABALHO, 'voz');

/** cena: número da cena do roteiro; id: identificador do clipe; frases: texto oficial, frase a frase. */
export const CLIPES = [
  { id: 'c0', cena: 0, frases: [
    'Oi! Neste vídeo você vai ver, em menos de cinco minutos, como pedir documentos a um cliente pelo TeMandei: sem WhatsApp perdido e sem planilha.',
    'Vamos acompanhar a Ana, de um escritório pequeno, pedindo o fechamento do mês da Padaria Pão Quente.',
  ] },
  { id: 'c1', cena: 1, frases: [
    'Tudo começa em Clientes.',
    'Aqui ficam todos os clientes do escritório.',
    'Para cadastrar um novo, clique em Novo cliente.',
    "Digite o nome (Padaria Pão Quente) e, se quiser, uma etiqueta, como 'Simples'.",
    'As etiquetas ajudam a achar e filtrar clientes depois.',
    'Agora o mais importante: o contato, a pessoa que vai receber o pedido.',
    'Preencha o nome, a Maria, o e-mail e o telefone com WhatsApp.',
    'Com o e-mail, os avisos saem sozinhos; com o telefone, você também pode chamar pelo WhatsApp.',
    'Clique em Criar cliente.',
    'Pronto, cadastrado.',
  ] },
  { id: 'c2', cena: 2, frases: [
    'De volta à lista, o novo cliente já aparece.',
    'Clique nele.',
    'Aqui está a ficha, com os dados e os contatos.',
    'Para pedir documentos, é só clicar em Nova solicitação.',
  ] },
  { id: 'c3', cena: 3, frases: [
    'O cliente e a Maria já vêm escolhidos.',
    'Agora escolha o modelo, uma lista pronta de documentos.',
    'Vamos usar o Fechamento mensal, com extrato, notas fiscais e folha de pagamento.',
    'Os obrigatórios sempre vão; já os opcionais, você decide.',
    'Aqui não vamos pedir nenhum.',
    'O prazo já vem do modelo, e deixe os lembretes automáticos ligados: eles cobram o cliente por você.',
    'Clique em Criar solicitação.',
    'Pronto! Repare: o link já foi enviado por e-mail para a Maria, você não precisa fazer nada.',
    'Se quiser reforçar, o botão de WhatsApp abre a conversa com a mensagem pronta.',
  ] },
  { id: 'c4a', cena: 4, frases: [
    'Agora o outro lado: a Maria.',
    'Ela recebe um e-mail do escritório e toca no link.',
    'Sem cadastro, sem senha, sem baixar aplicativo.',
  ] },
  { id: 'c4b', cena: 4, frases: [
    'A página abre no celular e conversa com ela: diz quem pediu, o prazo e o que vai precisar.',
    'Ela toca em Próximo e em Começar.',
    'É um documento de cada vez, com a explicação de onde achar.',
    'Primeiro o extrato: Escolher arquivos, ou Tirar foto, se estiver no papel.',
    'Continuar.',
    'Depois as notas fiscais.',
    'E a folha de pagamento?',
    'A Maria não está com ela agora.',
    'Sem problema: Pular por enquanto.',
    'O que ela já mandou fica salvo, e ela volta depois pelo mesmo link.',
  ] },
  { id: 'c5', cena: 5, frases: [
    'Do lado do escritório, a solicitação já aparece como Em andamento.',
    'Ao abrir, você vê o que chegou, o que falta e os lembretes que estão programados.',
  ] },
  { id: 'c6a', cena: 6, frases: [
    'Dois dias depois, a Maria ainda não mandou a folha.',
    'E você nem precisou lembrar: o TeMandei mandou sozinho um lembrete, só com o que falta, avisando que é uma mensagem automática.',
    'Ele só sai em dia útil, em horário comercial, e para sozinho quando o cliente termina.',
  ] },
  { id: 'c6b', cena: 6, frases: [
    'Se quiser cobrar antes, o botão Avisar o cliente do que falta manda na hora.',
  ] },
  { id: 'c7', cena: 7, frases: [
    'A Maria abre o mesmo link, e a página já leva direto ao que faltava.',
    'Ela envia a folha, e pronto: obrigatórios enviados, obrigado!',
  ] },
  { id: 'c8a', cena: 8, frases: [
    'Você recebe um aviso por e-mail assim que ela termina.',
  ] },
  { id: 'c8b', cena: 8, frases: [
    'Em Solicitações, o status agora é Tudo enviado.',
    'Abra a solicitação: aqui estão os três documentos.',
    'Clique em Visualizar para conferir sem baixar nada.',
    'Se algum estiver errado, você pede a correção e o cliente refaz pelo mesmo link.',
    'Está tudo certo?',
    'Aceitar todos os enviados e depois Concluir solicitação.',
  ] },
  { id: 'c8c', cena: 8, frases: [
    'Para levar os arquivos ao seu sistema, Baixar ZIP: uma pasta com o nome do cliente, o mês, e cada documento numerado e com o nome certo, pronto para organizar.',
  ] },
  { id: 'c8d', cena: 8, frases: [
    'E o Protocolo em PDF guarda o registro de tudo: o que foi pedido, quando e o que chegou.',
  ] },
  { id: 'c9', cena: 9, frases: [
    'Resumindo: você cadastrou o cliente, pediu os documentos, o TeMandei cobrou sozinho, e você só conferiu e baixou.',
    'Experimente com um cliente seu.',
  ] },
];

/** O que vai para o sintetizador de voz: a mesma frase, com respelling só onde a voz tende a errar (a legenda usa o texto oficial). */
export const paraFala = (t) => t.replace(/TeMandei/g, 'Te Mandei').replace(/WhatsApp/g, 'uátsapi').replace(/\bZIP\b/g, 'zip');

export const nomeWav = (clipe, i) => `${clipe.id}-${String(i + 1).padStart(2, '0')}.wav`;

export function lerDuracoes() {
  return JSON.parse(readFileSync(join(TRABALHO, 'duracoes.json'), 'utf8'));
}

function duracaoWav(arq) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arq], { encoding: 'utf8' });
  return parseFloat(r.stdout);
}

const ehPrincipal = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (ehPrincipal) {
  mkdirSync(VOZ, { recursive: true });
  const itens = CLIPES.flatMap((c) => c.frases.map((f, i) => ({ arq: join(VOZ, nomeWav(c, i)), texto: paraFala(f) })));
  const json = join(TRABALHO, 'fala.json');
  writeFileSync(json, JSON.stringify(itens, null, 1), 'utf8');
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(raiz, 'e2e', 'sintetizar-voz.ps1'), json], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('A síntese de voz falhou'); process.exit(1); }
  const out = {};
  for (const c of CLIPES) out[c.id] = c.frases.map((_, i) => +duracaoWav(join(VOZ, nomeWav(c, i))).toFixed(3));
  writeFileSync(join(TRABALHO, 'duracoes.json'), JSON.stringify(out, null, 1));
  const total = Object.values(out).flat().reduce((a, b) => a + b, 0);
  console.log(`Vozes geradas: ${itens.length} frases, ${total.toFixed(1)} s de fala (sem pausas).`);
  for (const c of CLIPES) console.log(`  ${c.id}: ${out[c.id].reduce((a, b) => a + b, 0).toFixed(1)} s em ${c.frases.length} frase(s)`);
}
