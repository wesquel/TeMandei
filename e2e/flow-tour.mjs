/*
 * Passo a passo do cadastro de cliente no navegador: abre sozinho no primeiro acesso (cadastro manual e importação), escurece a tela e
 * destaca um elemento por vez, não deixa clicar no que está por trás, fecha com Pular, Entendi ou Esc, não volta sozinho depois de visto
 * e reabre pelo botão de ajuda. Também confere no celular (o balão cabe na janela).
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e o painel (4200) em execução.
 * Uso:  node e2e/flow-tour.mjs        (BASE muda o endereço; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import './require-open-signup.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const SHOTS = process.env.SHOTS;
const stamp = Date.now();
const email = `tour-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const errors = [];
const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
});
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function api(method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const xsrf = document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.split('=')[1];
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(xsrf ? { 'X-XSRF-TOKEN': decodeURIComponent(xsrf) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, { method, path, body });
}

const balao = () => page.locator('.tour__balao');
const contador = async () => (await page.locator('.tour__contador').innerText()).trim();
const proximo = async () => { await page.locator('[data-tour-avancar]').click(); await page.waitForTimeout(300); };
/** O destaque (caixa transparente com a sombra que escurece o resto) cobre este elemento? */
const destacando = async (seletor) => page.evaluate((s) => {
  const alvo = document.querySelector(s)?.getBoundingClientRect();
  const foco = document.querySelector('.tour__foco')?.getBoundingClientRect();
  return !!alvo && !!foco && foco.left <= alvo.left && foco.top <= alvo.top && foco.right >= alvo.right && foco.bottom >= alvo.bottom;
}, seletor);
const balaoNaJanela = async () => page.evaluate(() => {
  const b = document.querySelector('.tour__balao')?.getBoundingClientRect();
  return !!b && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
});

// ------------------------------------------------------------------ conta nova: o tour do cadastro manual abre sozinho
await page.goto(BASE + '/cadastrar');
await page.getByLabel('Nome do escritório').fill('Escritório Tour');
await page.getByLabel('Seu nome').fill('Tânia Tour');
await page.getByLabel('E-mail').fill(email);
await page.getByLabel('Senha', { exact: true }).fill(password);
await page.getByLabel('Confirme a senha').fill(password);
await page.getByRole('button', { name: 'Criar conta' }).click();
await page.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Tânia./ }).waitFor();
// conta nova: o Hoje abre sozinho o passo a passo da conta sem movimento (os testes dele ficam mais abaixo, com `percorrer`)
await balao().waitFor();
await page.waitForTimeout(500);
check('na conta nova o Hoje abre o próprio passo a passo', (await contador()).includes('Passo 1 de 4') && (await destacando('[data-tour="hoje-nova"]')));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

await page.goto(BASE + '/clientes/novo');
await balao().waitFor();
await page.waitForTimeout(400);
check('no primeiro acesso ao cadastro, o passo a passo abre sozinho no passo 1 de 5', (await contador()).includes('Passo 1 de 5'));
check('o primeiro passo destaca o campo do nome', await destacando('[data-tour="cliente-nome"]'));
check('o foco vai para o balão (o leitor de tela lê o título)', await page.evaluate(() => document.activeElement?.classList.contains('tour__balao')));
check('o balão tem nome e descrição acessíveis', await page.evaluate(() => {
  const b = document.querySelector('.tour__balao');
  return !!document.getElementById(b.getAttribute('aria-labelledby'))?.textContent && !!document.getElementById(b.getAttribute('aria-describedby'))?.textContent;
}));
check('o resto da tela não recebe cliques enquanto o passo a passo está aberto', await page.evaluate(() => {
  const botao = document.querySelector('[data-tour="cliente-criar"]').getBoundingClientRect();
  return document.elementFromPoint(botao.left + botao.width / 2, botao.top + botao.height / 2)?.classList.contains('tour__bloqueio');
}));
await shot('60-tour-cliente-passo1');

await proximo();
check('Próximo destaca as etiquetas', (await contador()).includes('Passo 2 de 5') && (await destacando('[data-tour="cliente-etiquetas"]')));
await proximo();
check('depois, o cartão do primeiro contato', (await contador()).includes('Passo 3 de 5') && (await destacando('[data-tour="cliente-contato"]')));
await page.getByRole('button', { name: 'Voltar' }).click();
await page.waitForTimeout(300);
check('Voltar retorna ao passo anterior', (await contador()).includes('Passo 2 de 5'));
await proximo();
await proximo();
check('o passo do botão Criar cliente o destaca', (await contador()).includes('Passo 4 de 5') && (await destacando('[data-tour="cliente-criar"]')));
await proximo();
const circulo = await page.evaluate(() => {
  const foco = document.querySelector('.tour__foco');
  const caixa = foco.getBoundingClientRect();
  return foco.classList.contains('tour__foco--circulo') && Math.abs(caixa.width - caixa.height) < 1 && getComputedStyle(foco).borderRadius !== '0px';
});
check('o último passo mostra o botão de ajuda num círculo', (await contador()).includes('Passo 5 de 5') && circulo && (await destacando('[data-tour="ajuda"]')));
await shot('61-tour-cliente-ajuda');
check('no último passo não há Pular e o botão vira "Entendi"', (await page.locator('[data-tour-pular]').count()) === 0
  && (await page.locator('[data-tour-avancar]').innerText()).includes('Entendi'));
await proximo();
check('Entendi fecha o passo a passo e devolve o foco ao botão de ajuda', (await balao().count()) === 0
  && (await page.evaluate(() => document.activeElement?.getAttribute('data-tour'))) === 'ajuda');

await page.reload();
await page.locator('h1', { hasText: 'Novo cliente' }).waitFor();
await page.waitForTimeout(1000);
check('depois de visto, não abre sozinho de novo', (await balao().count()) === 0);
await page.getByRole('button', { name: /Ajuda/ }).click();
await balao().waitFor();
check('o botão de ajuda reabre o passo a passo desde o início', (await contador()).includes('Passo 1 de 5'));
await page.keyboard.press('Tab');
await page.keyboard.press('Tab');
await page.keyboard.press('Tab');
await page.keyboard.press('Tab');
check('o Tab não escapa do balão', await page.evaluate(() => !!document.activeElement?.closest('.tour__balao')));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Esc fecha o passo a passo', (await balao().count()) === 0);

// ------------------------------------------------------------------ importação: o tour é outro e também abre sozinho
await page.goto(BASE + '/clientes/importar');
await balao().waitFor();
await page.waitForTimeout(400);
check('a importação tem o seu passo a passo, que abre sozinho (passo 1 de 4)', (await contador()).includes('Passo 1 de 4'));
check('o primeiro passo destaca a escolha do arquivo', await destacando('[data-tour="importar-arquivo"]'));
await proximo();
check('sem arquivo escolhido, o passo das colunas escurece tudo e fala no centro', await page.evaluate(() => {
  const b = document.querySelector('.tour__balao').getBoundingClientRect();
  return document.querySelector('.tour__foco').classList.contains('tour__foco--vazio') && Math.abs(b.left + b.width / 2 - innerWidth / 2) < 2;
}));
await shot('62-tour-importar-sem-arquivo');
await page.locator('[data-tour-pular]').click();
await page.waitForTimeout(200);
check('Pular fecha o passo a passo', (await balao().count()) === 0);

await page.locator('#arquivo').setInputFiles({ name: 'clientes.csv', mimeType: 'text/csv', buffer: Buffer.from('Cliente,E-mail\nMercado Um,um@teste.com\nMercado Dois,dois@teste.com\n') });
await page.locator('[data-tour="importar-colunas"]').waitFor();
await page.getByRole('button', { name: /Ajuda/ }).click();
await balao().waitFor();
await proximo();
check('com o arquivo escolhido, o passo das colunas as destaca', await destacando('[data-tour="importar-colunas"]'));
await proximo();
check('e o passo seguinte destaca os botões de validar e importar', await destacando('[data-tour="importar-acoes"]'));
await shot('63-tour-importar-botoes');
await page.keyboard.press('Escape');

// ------------------------------------------------------------------ modelos: lista, começar um modelo novo e editor
await page.goto(BASE + '/modelos');
await balao().waitFor();
await page.waitForTimeout(400);
check('a lista de modelos abre o passo a passo sozinha (passo 1 de 4)', (await contador()).includes('Passo 1 de 4'));
check('o primeiro passo destaca o botão Novo modelo', await destacando('[data-tour="modelos-novo"]'));
await proximo();
check('depois, a tabela dos modelos do escritório', await destacando('[data-tour="modelos-meus"]'));
await proximo();
check('depois, a biblioteca de modelos prontos', await destacando('[data-tour="modelos-biblioteca"]'));
await proximo();
check('e o botão de ajuda, num círculo', await destacando('[data-tour="ajuda"]') && (await page.locator('.tour__foco--circulo').count()) === 1);
await proximo();
await page.reload();
await page.locator('h1', { hasText: 'Modelos' }).waitFor();
await page.waitForTimeout(1000);
check('a lista de modelos não abre sozinha de novo', (await balao().count()) === 0);

await page.goto(BASE + '/modelos/novo');
await balao().waitFor();
await page.waitForTimeout(400);
check('o modelo novo começa com o passo a passo de "por onde começar" (passo 1 de 4)', (await contador()).includes('Passo 1 de 4'));
check('ele destaca os tipos de pedido', await destacando('[data-tour="modelo-tipos"]'));
await proximo();
check('depois, copiar um modelo que já existe', await destacando('[data-tour="modelo-copiar"]'));
await proximo();
check('depois, começar em branco', await destacando('[data-tour="modelo-em-branco"]'));
await shot('65-tour-modelo-comecar');
await proximo();
await proximo();
check('Entendi fecha e o passo a passo do começo não volta', (await balao().count()) === 0);

await page.locator('[data-categoria="FECHAMENTO_MENSAL"]').click();
await page.locator('#usar-sugeridos').click();
await balao().waitFor();
await page.waitForTimeout(400);
check('ao entrar no editor abre o passo a passo do editor (passo 1 de 8)', (await contador()).includes('Passo 1 de 8'));
check('ele começa por nome, tipo e prazo', await destacando('[data-tour="modelo-basico"]'));
await proximo();
check('depois, os lembretes automáticos', await destacando('[data-tour="modelo-lembretes"]'));
await proximo();
check('depois, a adição rápida de documentos', await destacando('[data-tour="modelo-adicao"]'));
await proximo();
check('depois, a biblioteca de itens e a lista colada', await destacando('[data-tour="modelo-biblioteca"]'));
await proximo();
check('depois, a primeira linha da lista de itens', await destacando('[data-itens] .item-row'));
await shot('66-tour-modelo-itens');
await proximo();
check('depois, o botão Como o cliente vê', await destacando('[data-tour="modelo-previa"]'));
await proximo();
check('depois, os botões de salvar', await destacando('[data-tour="modelo-salvar"]'));
await shot('67-tour-modelo-salvar');
await proximo();
check('o último passo é o botão de ajuda', (await contador()).includes('Passo 8 de 8') && (await destacando('[data-tour="ajuda"]')));
await proximo();
await page.getByRole('button', { name: /Ajuda/ }).click();
await balao().waitFor();
check('no editor, o botão de ajuda reabre o passo a passo do editor', (await contador()).includes('Passo 1 de 8'));
await page.keyboard.press('Escape');

// ------------------------------------------------------------------ Minha conta, Configurações e Assinatura
/** Abre a tela, confere que o passo a passo abre sozinho, que cada passo destaca o seu alvo (o último é o botão de ajuda, num círculo) e que não volta depois de visto. */
async function percorrer(nome, caminho, titulo, passosEsperados, conferir = () => passosEsperados) {
  if (caminho) await page.goto(BASE + caminho);
  await balao().waitFor();
  await page.waitForTimeout(500);
  const total = Number((await contador()).match(/de (\d+)/)[1]);
  const alvos = conferir(total);
  check(`${nome}: o passo a passo abre sozinho com ${alvos.length} passos`, total === alvos.length, `viu ${total}`);
  for (let i = 0; i < alvos.length; i++) {
    const noPasso = (await contador()).includes(`Passo ${i + 1} de ${alvos.length}`);
    const circulo = alvos[i] === '[data-tour="ajuda"]' ? (await page.locator('.tour__foco--circulo').count()) === 1 : true;
    check(`${nome}: passo ${i + 1} destaca ${alvos[i]}`, noPasso && circulo && (await destacando(alvos[i])));
    if (i === Math.floor(alvos.length / 2)) await shot(`68-tour-${(caminho ?? '/hoje').slice(1).replace('/', '-')}`);
    await proximo();
  }
  check(`${nome}: Entendi fecha o passo a passo`, (await balao().count()) === 0);
  await page.reload();
  await page.locator('h1', { hasText: titulo }).waitFor();
  await page.waitForTimeout(1000);
  check(`${nome}: depois de visto, não abre sozinho de novo`, (await balao().count()) === 0);
  await page.getByRole('button', { name: /Ajuda/ }).click();
  await balao().waitFor();
  check(`${nome}: o botão de ajuda reabre desde o início`, (await contador()).includes(`Passo 1 de ${alvos.length}`));
  await page.keyboard.press('Escape');
}

await percorrer('Minha conta', '/minha-conta', 'Minha conta', 5, () => [
  '[data-cartao="perfil"]', '[data-cartao="doisFatores"]', '[data-cartao="avisos"]', '[data-cartao="aparelhos"]', '[data-tour="ajuda"]',
]);
await percorrer('Configurações', '/configuracoes', 'Configurações', 6, () => [
  '[data-cartao="escritorio"]', '[data-cartao="arquivos"]', '[data-cartao="atrasos"]', '[data-cartao="emails"]', '[data-cartao="logo"]', '[data-tour="ajuda"]',
]);
// o cartão de pagamento só existe quando este ambiente tem a chave do Asaas: com ele são 6 passos, sem ele 5
await percorrer('Assinatura', '/assinatura', 'Assinatura', 6, (total) => [
  '[data-tour="assinatura-uso"]', '[data-tour="assinatura-situacao"]', ...(total === 6 ? ['[data-pagamento]'] : []),
  '[data-tour="assinatura-planos"]', '[data-tour="assinatura-historico"]', '[data-tour="ajuda"]',
]);

// ------------------------------------------------------------------ Solicitações: lista, nova e detalhe
await percorrer('Solicitações', '/solicitacoes', 'Solicitações', 5, () => [
  '[data-tour="solic-nova"]', '[data-tour="solic-busca"]', '[data-tour="solic-filtros"]', '[data-tour="solic-tabela"]', '[data-tour="ajuda"]',
]);
await percorrer('Nova solicitação', '/solicitacoes/nova', 'Nova solicitação', 7, () => [
  '[data-tour="solic-cliente"]', '[data-tour="solic-modelo"]', '[data-tour="solic-titulo-prazo"]', '[data-tour="solic-lembretes"]',
  '[data-tour="solic-resumo"]', '[data-tour="solic-criar"]', '[data-tour="ajuda"]',
]);

const modeloTour = await api('POST', '/api/modelos', {
  nome: 'Fechamento do tour', categoria: 'FECHAMENTO_MENSAL', prazoPadraoDias: 7,
  itens: [{ titulo: 'Extrato', instrucao: 'Baixe no aplicativo do banco.', tipo: 'ARQUIVO', obrigatorio: true }],
});
const clienteTour = await api('POST', '/api/clientes', { nome: 'Mercado do tour', etiquetas: [], contatos: [{ nome: 'Rita', email: `rita-${stamp}@teste.com` }] });
const pedidoTour = await api('POST', '/api/solicitacoes', { clienteId: clienteTour.body.id, modeloId: modeloTour.body.id, titulo: 'Pedido do tour', lembretesAutomaticos: true });
check('solicitação de teste criada para o passo a passo do detalhe', pedidoTour.status === 201);
// os lembretes só aparecem na tela quando a solicitação tem lembretes: com eles são 6 passos, sem eles 5
await percorrer('Solicitação aberta', `/solicitacoes/${pedidoTour.body.solicitacao.id}`, 'Pedido do tour', 6, (total) => [
  '[data-tour="solic-acoes"]', '[data-tour="solic-andamento"]', '[data-tour="solic-link"]', ...(total === 6 ? ['[data-tour="solic-lembretes"]'] : []),
  '[data-tour="solic-itens"]', '[data-tour="ajuda"]',
]);

// ------------------------------------------------------------------ Hoje (com movimento), Clientes, Recorrências, Equipe e modelo da biblioteca
// o passo a passo do Hoje já foi visto na conta nova: apaga a marca para ver a versão com movimento (números e pendências)
await page.evaluate(() => localStorage.removeItem('temandei.tour.hoje'));
await percorrer('Hoje', '/hoje', /Tânia/, 6, (total) => [
  '[data-tour="hoje-nova"]', '[data-tour="menu"]', ...(total === 6 ? ['[data-onboarding]'] : []), '[data-tour="hoje-numeros"]', '[data-tour="hoje-pendencias"]', '[data-tour="ajuda"]',
]);
await percorrer('Clientes', '/clientes', 'Clientes', 5, () => [
  '[data-tour="clientes-novo"]', '[data-tour="clientes-importar"]', '[data-tour="clientes-filtros"]', '[data-tour="clientes-tabela"]', '[data-tour="ajuda"]',
]);
await percorrer('Cliente (edição)', `/clientes/${clienteTour.body.id}`, 'Mercado do tour', 5, () => [
  '[data-cartao="cliente"]', '[data-tour="cliente-contatos"]', '[data-tour="cliente-solicitar"]', '[data-tour="cliente-arquivar"]', '[data-tour="ajuda"]',
]);
// sem nenhuma recorrência o passo da lista não entra: são 2 passos
await percorrer('Recorrências', '/recorrencias', 'Recorrências', 2, () => ['[data-tour="rec-nova"]', '[data-tour="ajuda"]']);
await percorrer('Equipe', '/equipe', 'Equipe', 4, () => [
  '[data-tour="equipe-convidar"]', '[data-tour="equipe-pessoas"]', '[data-tour="equipe-convites"]', '[data-tour="ajuda"]',
]);
const biblioteca = await api('GET', '/api/modelos/biblioteca');
await percorrer('Modelo da biblioteca', `/modelos/${biblioteca.body[0].id}`, 'Ver modelo', 5, () => [
  '[data-tour="modelo-usar"]', '[data-tour="modelo-lembretes"]', '[data-tour="modelo-itens-cab"]', '[data-tour="modelo-previa"]', '[data-tour="ajuda"]',
]);

// ------------------------------------------------------------------ celular: o balão cabe na janela em todos os passos
await page.setViewportSize({ width: 390, height: 760 });
await page.goto(BASE + '/clientes/novo');
await page.locator('h1', { hasText: 'Novo cliente' }).waitFor();
await page.getByRole('button', { name: /Ajuda/ }).click();
await balao().waitFor();
await page.waitForTimeout(300);
let cabeEmTodos = true;
for (let i = 0; i < 5; i++) {
  cabeEmTodos = cabeEmTodos && (await balaoNaJanela());
  if (i === 2) await shot('64-tour-cliente-celular');
  await proximo();
}
check('no celular o balão cabe na janela nos cinco passos', cabeEmTodos);

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
