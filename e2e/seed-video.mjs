/*
 * Conta pronta para GRAVAR o vídeo de tutorial (cliente novo -> pedido -> cliente envia -> lembrete -> conferir e baixar o ZIP).
 * Deixa tudo o que o vídeo não ensina já feito, e nada do que ele ensina:
 *   - um escritório com 7 clientes na lista (o cliente do vídeo, "Padaria Pão Quente", fica de fora: é cadastrado na gravação);
 *   - o modelo "Fechamento mensal" com 3 itens obrigatórios (arquivos) e 1 opcional, prazo de 5 dias;
 *   - e-mail do contador confirmado (senão o aviso "cliente terminou de enviar" não chega) e checklist de primeiros passos dispensado.
 * Nenhuma solicitação é criada. Idempotente: se a conta já tem clientes, não repete.
 *
 * Pré-requisitos: `make up`, o backend no ar e o painel (4200). Se o cadastro estiver fechado (código de fundador), passe o código:
 *   FUNDADOR=SEU-CODIGO node e2e/seed-video.mjs
 * Uso:  node e2e/seed-video.mjs   -> entra com video@temandei.local / Cafe-com-leite-2026
 *
 * Os passos a passo do painel abrem sozinhos na primeira visita e cobririam a gravação. No navegador da gravação, uma vez, no
 * console (F12): ["clientes-lista","cliente-novo","cliente-editar","solicitacao-nova","solicitacoes-lista","solicitacao","hoje"].forEach(id => localStorage.setItem("temandei.tour." + id, "1"))
 */
import { execFileSync } from 'node:child_process';

const API = process.env.API ?? 'http://localhost:8080';
const EMAIL = process.env.VIDEO_EMAIL ?? 'video@temandei.local'; // VIDEO_EMAIL: outra conta (o ensaio usa uma descartável)
const PASSWORD = 'Cafe-com-leite-2026';
const jar = new Map();

async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
  if (jar.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = decodeURIComponent(jar.get('XSRF-TOKEN'));
  const response = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const [name, ...value] = pair.split('=');
    jar.set(name, value.join('='));
  }
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

function sql(query) {
  return execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-c', query], { stdio: 'pipe' });
}

await call('GET', '/api/auth/csrf');
let session = await call('POST', '/api/auth/login', { email: EMAIL, senha: PASSWORD });
if (session.status !== 200) {
  session = await call('POST', '/api/auth/register', {
    nomeEscritorio: 'Ana Contabilidade',
    nome: 'Ana Souza',
    email: EMAIL,
    senha: PASSWORD,
    codigoFundador: process.env.FUNDADOR || undefined,
  });
  if (session.status !== 201) {
    throw new Error('não foi possível criar a conta do vídeo (cadastro fechado? use FUNDADOR=código): ' + JSON.stringify(session.body));
  }
}

// o e-mail confirmado faz o aviso "cliente terminou de enviar" chegar; o checklist dispensado limpa a tela "Hoje"
sql(`update usuario set email_verificado_em = coalesce(email_verificado_em, now()), checklist_dispensado = true where lower(email) = '${EMAIL}'`);

const existing = await call('GET', '/api/clientes?tamanho=1');
if (existing.body.total > 0) {
  console.log('A conta do vídeo já tem clientes. Entre com', EMAIL, '/', PASSWORD);
  process.exit(0);
}

const clients = [
  ['Clínica Sorriso', 'Dra. Paula', 'paula@clinicasorriso.com.br', '(11) 98888-1111', ['Lucro presumido']],
  ['Construtora Alfa', 'Renato', 'renato@construtoraalfa.com.br', '(11) 93333-6666', ['Lucro real']],
  ['Escola Pequeno Passo', 'Sônia', 'sonia@pequenopasso.com.br', '(19) 92222-7777', ['Simples', 'Serviços']],
  ['Marcos Lima', 'Marcos', 'marcos.lima@email.com', '(31) 96666-3333', ['Pessoa física']],
  ['Oficina do Zé', 'José', 'ze@oficinadoze.com.br', '(41) 94444-5555', ['MEI']],
  ['Restaurante Sabor Caseiro', 'Dona Lúcia', 'lucia@saborcaseiro.com.br', '(11) 95555-4444', ['Simples', 'Varejo']],
  ['Salão Bela Vista', 'Marta', 'marta@salaobelavista.com.br', '(21) 97777-2222', ['Simples', 'Serviços']],
];
for (const [nome, contato, email, telefone, etiquetas] of clients) {
  const created = await call('POST', '/api/clientes', { nome, etiquetas, contatos: [{ nome: contato, email, telefone, canalPreferido: 'EMAIL' }] });
  if (created.status !== 201) throw new Error(`cliente "${nome}" não foi criado: ` + JSON.stringify(created.body));
}

const model = await call('POST', '/api/modelos', {
  nome: 'Fechamento mensal',
  descricao: 'Documentos que o escritório precisa todo mês para fechar a contabilidade do cliente.',
  categoria: 'FECHAMENTO_MENSAL',
  prazoPadraoDias: 5,
  itens: [
    { titulo: 'Extrato bancário', instrucao: 'Baixe o PDF do extrato do mês no aplicativo ou no internet banking do banco.', porQue: 'Para conferir as entradas e saídas do mês.', tipo: 'ARQUIVO', obrigatorio: true },
    { titulo: 'Notas fiscais emitidas', instrucao: 'Envie o relatório (ou as notas em PDF) de tudo o que a empresa vendeu no mês.', porQue: 'Para calcular os impostos sobre o faturamento.', tipo: 'ARQUIVO', obrigatorio: true },
    { titulo: 'Folha de pagamento', instrucao: 'Envie o resumo da folha do mês. Sem funcionários? Marque "não se aplica".', porQue: 'Para lançar salários e encargos.', tipo: 'ARQUIVO', obrigatorio: true, opcoesNaoSeAplica: ['Não tenho funcionários'] },
    { titulo: 'Comprovantes de despesas', instrucao: 'Fotos ou PDFs de boletos e recibos pagos no mês.', porQue: 'Ajudam a classificar as despesas.', tipo: 'ARQUIVO', obrigatorio: false },
  ],
});
if (model.status !== 201) throw new Error('o modelo não foi criado: ' + JSON.stringify(model.body));

console.log(`Conta do vídeo pronta: ${clients.length} clientes e o modelo "Fechamento mensal" (3 obrigatórios + 1 opcional).`);
console.log('Entre no painel com', EMAIL, '/', PASSWORD, '(http://localhost:4200)');
console.log('No vídeo, cadastre: Padaria Pão Quente, contato Maria, com e-mail e telefone. Grave em dia útil, das 8h às 20h.');
console.log('Para o "dois dias depois": make lembrete-agora SOLICITACAO="Pão Quente"');
