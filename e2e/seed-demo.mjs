/*
 * Dados de demonstração para ver o painel "vivo": um escritório com clientes e pedidos em vários estados
 * (aguardando, em andamento, completo e atrasado). Idempotente: se a conta já tem solicitações, não repete.
 *
 * Pré-requisitos: `make up` e o backend (perfil local) no ar.
 * Uso:  node e2e/seed-demo.mjs        → entra no painel com demo@temandei.local / Cafe-com-leite-2026
 */
import { execFileSync } from 'node:child_process';
import { minimalPdf } from './files.mjs';
import { writeFileSync } from 'node:fs';

const API = process.env.API ?? 'http://localhost:8080';
const EMAIL = 'demo@temandei.local';
const PASSWORD = 'Cafe-com-leite-2026';
const jar = new Map();

async function call(method, path, body, { cookies = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookies) {
    headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (jar.has('XSRF-TOKEN')) headers['X-XSRF-TOKEN'] = decodeURIComponent(jar.get('XSRF-TOKEN'));
  }
  const response = await fetch(path.startsWith('http') ? path : API + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (cookies) {
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const [name, ...value] = pair.split('=');
      jar.set(name, value.join('='));
    }
  }
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

await call('GET', '/api/auth/csrf');
let session = await call('POST', '/api/auth/login', { email: EMAIL, senha: PASSWORD });
if (session.status !== 200) {
  session = await call('POST', '/api/auth/register', {
    nomeEscritorio: 'Ana Contabilidade',
    nome: 'Ana Souza',
    email: EMAIL,
    senha: PASSWORD,
  });
  if (session.status !== 201) throw new Error('não foi possível criar a conta de demonstração: ' + JSON.stringify(session.body));
}
const existing = await call('GET', '/api/solicitacoes?tamanho=1');
if (existing.body.total > 0) {
  console.log('A demonstração já existe. Entre com', EMAIL, '/', PASSWORD);
  process.exit(0);
}

const library = (await call('GET', '/api/modelos/biblioteca')).body;
const model = (prefix) => library.find((m) => m.nome.startsWith(prefix)).id;
const people = [
  ['Padaria Pão Nosso', 'Sr. João', 'joao@padaria.com', '(11) 91234-5678', ['Simples', 'Varejo'], 'Fechamento mensal'],
  ['Clínica Sorriso', 'Dra. Paula', 'paula@clinicasorriso.com', '(11) 98888-1111', ['Lucro presumido'], 'Fechamento mensal'],
  ['Salão Bela Vista', 'Marta', 'marta@belavista.com', '(21) 97777-2222', ['Simples', 'Serviços'], 'Admissão'],
  ['Marcos Lima', 'Marcos', 'marcos@email.com', '(31) 96666-3333', ['Pessoa física'], 'IRPF 2027'],
  ['Restaurante Sabor Caseiro', 'Dona Lúcia', 'lucia@sabor.com', '(11) 95555-4444', ['Simples', 'Varejo'], 'Fechamento mensal'],
  ['Oficina do Zé', 'José', 'ze@oficina.com', '(41) 94444-5555', ['MEI'], 'Abertura de empresa'],
  ['Construtora Alfa', 'Renato', 'renato@alfa.com', '(11) 93333-6666', ['Lucro real'], null],
  ['Escola Pequeno Passo', 'Diretora Sônia', 'sonia@pequenopasso.com', '(19) 92222-7777', ['Simples', 'Serviços'], null],
];
const requests = [];
for (const [nome, contato, email, telefone, etiquetas, modelo] of people) {
  const client = await call('POST', '/api/clientes', {
    nome,
    etiquetas,
    contatos: [{ nome: contato, email, telefone, canalPreferido: 'WHATSAPP' }],
  });
  if (modelo) {
    const created = await call('POST', '/api/solicitacoes', { clienteId: client.body.id, modeloId: model(modelo) });
    requests.push({ nome, token: created.body.link.split('/').pop(), id: created.body.solicitacao.id });
  }
}

// O cliente final responde pela API pública: arquivos de verdade pela URL assinada.
async function respond(token, share) {
  const base = `/api/public/r/${token}`;
  const view = (await call('GET', base, undefined, { cookies: false })).body;
  const items = view.itens.filter((i) => i.obrigatorio);
  const take = Math.ceil(items.length * share);
  for (const item of items.slice(0, take)) {
    if (item.tipo === 'ARQUIVO') {
      const bytes = minimalPdf(`${item.titulo} ${token.slice(0, 6)}`);
      const started = await call('POST', `${base}/itens/${item.id}/envios`, { nome: 'documento.pdf', tamanho: bytes.length }, { cookies: false });
      await fetch(API + started.body.upload.url, { method: 'PUT', headers: started.body.upload.cabecalhos, body: bytes });
      await call('POST', `${base}/itens/${item.id}/envios/${started.body.arquivoId}/concluir`, undefined, { cookies: false });
    } else if (item.tipo === 'TEXTO') {
      await call('PUT', `${base}/itens/${item.id}/resposta`, { texto: 'Simples Nacional' }, { cookies: false });
    } else if (item.tipo === 'SIM_NAO') {
      await call('PUT', `${base}/itens/${item.id}/resposta`, { simNao: false }, { cookies: false });
    } else if (item.tipo === 'VALOR') {
      await call('PUT', `${base}/itens/${item.id}/resposta`, { valor: 1234.56 }, { cookies: false });
    } else if (item.tipo === 'DATA') {
      await call('PUT', `${base}/itens/${item.id}/resposta`, { data: '2026-09-30' }, { cookies: false });
    }
  }
}
const shares = [1, 0.4, 0.25, 1, 0.6, 0];
for (let i = 0; i < requests.length; i++) {
  if (shares[i] > 0) await respond(requests[i].token, shares[i]);
}

// Um pedido atrasado e um que vence hoje: o prazo não pode ser passado pela API, então ajustamos no banco.
const sql = (query) =>
  execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-c', query], { stdio: 'pipe' });
sql(`update solicitacao set prazo = current_date - 3 where id = '${requests[1].id}'`);
sql(`update solicitacao set prazo = current_date where id = '${requests[4].id}'`);
sql(`update solicitacao set prazo = current_date - 1 where id = '${requests[2].id}'`);

// Guarda os links para `e2e/shots.mjs` (capturas de tela das telas principais).
writeFileSync(new URL('.demo.json', import.meta.url), JSON.stringify(requests.map((r) => ({ nome: r.nome, link: `http://localhost:4201/r/${r.token}` })), null, 2));

console.log(`Demonstração criada: ${people.length} clientes e ${requests.length} solicitações.`);
console.log('Entre no painel com', EMAIL, '/', PASSWORD);
console.log('Link do cliente (Padaria, completo):', `http://localhost:4201/r/${requests[0].token}`);
console.log('Link do cliente (Marcos, IRPF completo):', `http://localhost:4201/r/${requests[3].token}`);
console.log('Link do cliente (Oficina, nada enviado):', `http://localhost:4201/r/${requests[5].token}`);
console.log('Link do cliente (Clínica, atrasada):', `http://localhost:4201/r/${requests[1].token}`);
