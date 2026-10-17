/*
 * Fluxo de solicitações no navegador (semana 3): o escritório cria uma solicitação a partir de um modelo da
 * biblioteca, o cliente final abre o link no celular (sem login), responde cada item e envia arquivos, e o
 * escritório acompanha, renova e revoga o link.
 *
 * Pré-requisitos: `make up`, o backend (perfil local), `npx ng serve office-app` e `npx ng serve client-page`.
 * Uso:  node e2e/flow-requests.mjs     (BASE e CLIENT_BASE mudam os endereços; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { minimalPdf } from './files.mjs';

const BASE = process.env.BASE ?? 'http://localhost:4200';
const CLIENT_BASE = process.env.CLIENT_BASE ?? 'http://localhost:4201';
const SHOTS = process.env.SHOTS;
const stamp = Date.now();
const email = `adm-${stamp}@teste.com`;
const password = 'Cafe-com-leite-2026';

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

// ------------------------------------------------------------------ escritório: conta e cliente
const admin = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
watch(admin);
await admin.goto(BASE + '/cadastrar');
await admin.getByLabel('Nome do escritório').fill('Escritório Silva');
await admin.getByLabel('Seu nome').fill('Ana Silva');
await admin.getByLabel('E-mail').fill(email);
await admin.getByLabel('Senha').fill(password);
await admin.getByRole('button', { name: 'Criar conta' }).click();
await admin.getByRole('heading', { name: /(Bom dia|Boa tarde|Boa noite), Ana./ }).waitFor();

await admin.getByRole('link', { name: 'Clientes', exact: true }).click();
await admin.getByRole('link', { name: 'Novo cliente' }).first().click();
await admin.getByLabel('Nome do cliente').fill('Padaria Pão Nosso');
await admin.getByRole('button', { name: 'Salvar', exact: true }).click();
await admin.getByText('Cliente criado. Agora adicione um contato.').waitFor();
await admin.getByLabel('Nome do contato').fill('Sr. João');
await admin.getByLabel('E-mail').fill('joao@padaria.com');
await admin.getByLabel('Telefone (WhatsApp)').fill('(11) 91234-5678');
await admin.getByRole('button', { name: 'Adicionar contato' }).click();
await admin.waitForFunction(() => [...document.querySelectorAll('input[type="tel"]')].some((el) => el.value === '+5511912345678'));

// ------------------------------------------------------------------ escritório: nova solicitação
await admin.getByRole('link', { name: 'Solicitações', exact: true }).click();
await admin.getByText(/Você ainda não pediu documentos/).waitFor();
check('lista de solicitações vazia convida a criar a primeira', true);
await admin.getByRole('link', { name: 'Nova solicitação' }).first().click();
await admin.getByRole('heading', { name: 'Nova solicitação' }).waitFor();
check('não dá para criar sem escolher cliente e modelo', await admin.getByRole('button', { name: 'Criar solicitação' }).isDisabled());
await admin.locator('#cliente').selectOption({ label: 'Padaria Pão Nosso' });
await admin.locator('#contato').waitFor();
const irpf = await admin.locator('#modelo option', { hasText: 'IRPF 2027' }).first().getAttribute('value');
await admin.locator('#modelo').selectOption(irpf);
await admin.getByText(/Prazo padrão deste modelo/).waitFor();
await admin.getByRole('button', { name: 'Criar solicitação' }).click();
await admin.getByText('Solicitação criada.').waitFor();
const link = (await admin.locator('.copy-box code').innerText()).trim();
check('o link do cliente aponta para a página do cliente final', new RegExp(`^${CLIENT_BASE}/r/[\\w-]{40,}$`).test(link), link.slice(0, 60));
const whatsapp = await admin.getByRole('link', { name: 'Enviar pelo WhatsApp' }).getAttribute('href');
check('o botão de WhatsApp leva o link ao telefone do contato', whatsapp?.startsWith('https://wa.me/5511912345678?text=') && whatsapp.includes(encodeURIComponent(link)), whatsapp?.slice(0, 50));
await shot(admin, '21-solicitacao-criada');

// ------------------------------------------------------------------ cliente final no celular
const clientContext = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, hasTouch: true });
const phone = await clientContext.newPage();
watch(phone);
const external = [];
phone.on('request', (r) => { if (!r.url().startsWith(CLIENT_BASE)) external.push(r.url()); });
await phone.goto(link);
await phone.getByRole('heading', { level: 1 }).waitFor();
check('a página mostra o escritório e o nome do contato', (await phone.locator('.client-page').innerText()).includes('Escritório Silva') && (await phone.locator('.client-page').innerText()).includes('Sr. João'));
const requiredRows = phone.locator('.checklist:not(.checklist--optional) .check-row');
const optionalRows = phone.locator('.checklist--optional .check-row');
const slideText = async () => (await phone.locator('.slide').innerText()).replace(/\s+/g, ' ');
check('sem nada enviado, o link abre em slides (boas-vindas) e não na lista', (await phone.locator('.slide').count()) === 1 && (await phone.locator('.welcome').count()) === 0);
check('o primeiro slide cumprimenta pelo nome e explica o que vai acontecer', /(Bom dia|Boa tarde|Boa noite), Sr\. João!/.test(await phone.getByRole('heading', { level: 1 }).innerText()) && (await slideText()).includes('Primeiro, 5 itens obrigatórios') && (await slideText()).includes('Depois, 7 itens opcionais') && (await slideText()).includes('O escritório confere'));
check('o prazo aparece em linguagem de gente', /Prazo: \d\d\/\d\d\/\d{4} \(faltam \d+ dias\)/.test(await phone.locator('.deadline').innerText()));
check('os pontinhos mostram que são 2 slides', (await phone.locator('.dots__dot').count()) === 2);
await shot(phone, '22-cliente-inicio');
await phone.getByRole('button', { name: 'Próximo' }).click();
await phone.getByRole('heading', { name: 'Documentos obrigatórios' }).waitFor();
check('o segundo slide explica a etapa dos obrigatórios e lista o que vem', (await phone.locator('.preview li').count()) === 5 && (await slideText()).includes('Sem o documento agora?'));
await shot(phone, '29-cliente-obrigatorios');

const dir = mkdtempSync(join(tmpdir(), 'coleta-e2e-'));
const pdf = join(dir, 'extrato.pdf');
writeFileSync(pdf, minimalPdf('Extrato de teste'));
const exe = join(dir, 'virus.exe');
writeFileSync(exe, Buffer.from('MZ'));
const counter = phone.locator('.step__counter');
const picker = phone.locator('.step input[type="file"]:not([capture])');

// ---- passo a passo: obrigatórios, um por vez
await phone.getByRole('button', { name: 'Começar' }).click();
await counter.waitFor();
check('"Começar" leva ao primeiro item obrigatório', (await counter.innerText()) === 'Obrigatório · 1 de 5');
await shot(phone, '29-cliente-passo');
await picker.setInputFiles(exe);
await phone.getByText(/Esse tipo de arquivo não é aceito/).waitFor();
await phone.getByRole('button', { name: 'Descartar' }).click();
check('um arquivo .exe é recusado antes de enviar', true);
check('sem enviar nada, o botão é "Pular por enquanto"', await phone.getByRole('button', { name: 'Pular por enquanto' }).isVisible());
await picker.setInputFiles(pdf);
await phone.getByText('extrato.pdf').waitFor();
await phone.getByRole('button', { name: 'Continuar' }).waitFor();
check('depois de enviar, o botão vira "Continuar"', true);
await phone.getByRole('button', { name: 'Remover' }).click();
await phone.getByRole('button', { name: 'Pular por enquanto' }).waitFor();
check('remover o arquivo devolve o item a pendente', true);
await picker.setInputFiles(pdf);
await phone.getByText('extrato.pdf').waitFor();
await phone.getByRole('button', { name: 'Continuar' }).click();
await phone.getByText('Obrigatório · 2 de 5').waitFor();
await picker.setInputFiles(pdf);
await phone.getByRole('button', { name: 'Continuar' }).click();
await phone.getByText('Obrigatório · 3 de 5').waitFor();
await phone.reload();
await phone.locator('.welcome').waitFor();
check('no meio dos obrigatórios, reabrir o link pula os slides e vai à visão geral', (await phone.locator('.slide').count()) === 0 && (await phone.getByRole('heading', { level: 1 }).innerText()).includes('Faltam 3 itens'));
await phone.getByRole('button', { name: 'Continuar' }).click();
await phone.getByText('Obrigatório · 3 de 5').waitFor();
await phone.getByRole('button', { name: 'Não', exact: true }).click();
await phone.getByText('Obrigatório · 4 de 5').waitFor();
check('responder sim ou não avança sozinho para o próximo item', true);
await phone.getByRole('button', { name: 'Não', exact: true }).click();
await phone.getByText('Obrigatório · 5 de 5').waitFor();
await phone.locator('textarea').fill('Simples Nacional');
await phone.getByRole('button', { name: 'Salvar e continuar' }).click();
await phone.getByRole('heading', { name: 'Obrigatórios enviados, obrigado!' }).waitFor();
check('ao terminar o último obrigatório, a página agradece', true);
await shot(phone, '23-cliente-completo');

// ---- depois, os opcionais (sem obrigar)
await phone.getByRole('button', { name: 'Próximo' }).click();
await phone.getByRole('heading', { name: 'Documentos opcionais' }).waitFor();
check('o slide dos opcionais explica que não são obrigatórios e lista os 7', (await slideText()).includes('não são obrigatórios') && (await phone.locator('.preview li').count()) === 7);
await phone.getByRole('button', { name: 'Enviar os opcionais' }).click();
await phone.getByText('Opcional · 1 de 7').waitFor();
check('os opcionais avisam que podem ser pulados', (await phone.locator('.step__optional').innerText()).includes('pode pular'));
await phone.getByRole('button', { name: 'Pular por enquanto' }).click();
await phone.getByText('Opcional · 2 de 7').waitFor();
await phone.getByRole('button', { name: 'Não se aplica a mim' }).click();
await phone.getByLabel('Por que não se aplica?').fill('Não recebo aposentadoria');
await phone.getByRole('button', { name: 'Confirmar' }).click();
await phone.getByText('Opcional · 3 de 7').waitFor();
check('"não se aplica" também avança sozinho', true);
await phone.getByRole('button', { name: 'Todos os itens' }).click();
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('a visão geral mostra o obrigatório completo', /5 de 5/.test(await phone.locator('.welcome .an-progress').innerText()));
check('cada item enviado ou respondido ganha o selo de pronto', (await phone.locator('.check-row__icon--ok').count()) === 5);
const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
check('a página do cliente não estoura a largura no celular', !overflow);
await phone.reload();
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('recarregar a página mantém as respostas', (await phone.locator('.check-row__icon--ok').count()) === 5);
await phone.locator('.check-row', { hasText: 'Informe do empregador' }).click();
await phone.getByText('Obrigatório · 1 de 5').waitFor();
await phone.goBack();
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('o botão voltar do celular volta para a visão geral', true);

// ------------------------------------------------------------------ escritório acompanha
await admin.getByRole('link', { name: 'Ver solicitação' }).click();
await admin.getByRole('heading', { level: 1 }).waitFor();
await admin.locator('.an-badge', { hasText: 'Completa' }).first().waitFor();
check('o escritório vê a solicitação completa', true);
const detail = await admin.locator('.page').innerText();
check('o histórico mostra criação, arquivo enviado e conclusão', ['Solicitação criada', 'Arquivo enviado', 'Arquivo removido', 'Todos os itens obrigatórios prontos'].every((t) => detail.includes(t)));
check('as respostas e os arquivos aparecem no detalhe', detail.includes('Simples Nacional') && detail.includes('extrato.pdf'));
await shot(admin, '24-solicitacao-detalhe');

// ------------------------------------------------------------------ revisão: baixar, pedir correção, cliente reenvia
// um item OBRIGATÓRIO com arquivo: pedir correção nele reabre o andamento (num opcional, o pedido continuaria completo)
const reviewRow = admin.locator('.rows > li.row', { hasText: 'Obrigatório' }).filter({ hasText: 'extrato.pdf' }).first();
const reviewTitle = (await reviewRow.locator('.row__title').innerText()).trim();
const [downloaded] = await Promise.all([
  admin.waitForEvent('download'),
  reviewRow.getByRole('button', { name: 'Baixar' }).first().click(),
]);
check('o escritório baixa o arquivo enviado pelo cliente', downloaded.suggestedFilename() === 'extrato.pdf', downloaded.suggestedFilename());
await admin.getByText('Arquivo baixado').first().waitFor();
check('cada download fica registrado no histórico', true);
await reviewRow.getByRole('button', { name: 'Pedir correção' }).click();
await reviewRow.getByLabel('O que precisa ser corrigido?').fill('O extrato é de agosto');
await reviewRow.getByRole('button', { name: 'Enviar pedido' }).click();
await reviewRow.locator('.an-badge', { hasText: 'Precisa corrigir' }).waitFor();
check('pedir correção reabre o andamento da solicitação', (await admin.locator('header .an-badge', { hasText: 'Em andamento' }).count()) === 1);
await phone.reload();
await phone.locator('.checklist--fix .check-row--fix').waitFor();
check('a visão geral destaca o item que precisa de correção', (await phone.locator('.checklist--fix .check-row--fix').innerText()).includes(reviewTitle) && (await phone.locator('.checklist--fix .check-row--fix').innerText()).includes('O extrato é de agosto'));
check('o botão principal leva direto à correção', (await phone.getByRole('button', { name: 'Corrigir o que foi pedido' }).count()) === 1);
await phone.getByRole('button', { name: 'Corrigir o que foi pedido' }).click();
await phone.getByText('O escritório pediu uma correção').waitFor();
check('o cliente vê o motivo e o item volta a exigir ação', (await phone.locator('app-item').innerText()).includes('O extrato é de agosto'));
await shot(phone, '27-cliente-correcao');
const fixedPdf = join(dir, 'extrato-corrigido.pdf');
writeFileSync(fixedPdf, minimalPdf('Extrato corrigido de setembro'));
await picker.setInputFiles(fixedPdf);
await phone.locator('app-item .an-badge', { hasText: 'Enviado' }).waitFor();
await phone.getByRole('button', { name: 'Todos os itens' }).click();
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('ao reenviar, o item volta a "Enviado" e o pedido a completo', true);

// ------------------------------------------------------------------ renovar e revogar
await admin.getByRole('button', { name: 'Gerar novo link' }).click();
await admin.locator('.copy-box code').waitFor();
const newLink = (await admin.locator('.copy-box code').innerText()).trim();
check('gerar novo link entrega outro endereço', newLink !== link && newLink.startsWith(`${CLIENT_BASE}/r/`));
await phone.reload();
await phone.getByRole('heading', { name: 'Este link não funciona' }).waitFor();
check('o link antigo deixa de funcionar', true);
await phone.goto(newLink);
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('o link novo abre a mesma solicitação', true);
await admin.getByRole('button', { name: 'Revogar link' }).click();
await admin.getByText('Sem link ativo').waitFor();
await phone.reload();
await phone.getByRole('heading', { name: 'Este link não funciona' }).waitFor();
check('revogar bloqueia o acesso', true);
await shot(phone, '25-link-invalido');
await admin.getByRole('link', { name: 'Solicitações', exact: true }).first().click();
await admin.locator('table tbody tr', { hasText: 'Padaria Pão Nosso' }).locator('.an-badge', { hasText: 'Completa' }).waitFor();
check('a lista mostra a solicitação como completa', true);

// ------------------------------------------------------------------ segundo pedido: valor, data e "sim" com arquivo
const modelId = await admin.evaluate(async () => {
  const xsrf = decodeURIComponent(document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.split('=')[1] ?? '');
  const item = (titulo, tipo, obrigatorio, extra = {}) => ({ titulo, instrucao: null, tipo, obrigatorio, sensivel: false, pedeArquivoSeSim: false, ...extra });
  const response = await fetch('/api/modelos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf },
    body: JSON.stringify({
      nome: 'Cadastro rápido', descricao: null, categoria: 'OUTRO', prazoPadraoDias: 5, sequenciaLembretes: [], revisadoPorContador: false,
      itens: [
        item('Regime tributário', 'TEXTO', true),
        item('Faturamento do mês', 'VALOR', true),
        item('Data de abertura', 'DATA', true),
        item('Tem funcionários?', 'SIM_NAO', true, { pedeArquivoSeSim: true }),
        item('Observações', 'TEXTO', false),
      ],
    }),
  });
  return (await response.json()).id;
});
await admin.goto(BASE + '/solicitacoes/nova');
await admin.locator('#cliente option', { hasText: 'Padaria Pão Nosso' }).waitFor({ state: 'attached' });
await admin.locator('#cliente').selectOption({ label: 'Padaria Pão Nosso' });
await admin.locator('#contato').waitFor();
await admin.locator('#modelo').selectOption(modelId);
await admin.getByLabel('Título (opcional)').fill('Cadastro de março');
await admin.getByRole('button', { name: 'Criar solicitação' }).click();
await admin.getByText('Solicitação criada.').waitFor();
const link2 = (await admin.locator('.copy-box code').innerText()).trim();

await phone.goto(link2);
await phone.getByRole('heading', { level: 1 }).waitFor();
check('o segundo pedido abre em slides e conta 4 obrigatórios e 1 opcional', (await slideText()).includes('Primeiro, 4 itens obrigatórios') && (await slideText()).includes('Depois, 1 item opcional'));
await phone.getByRole('button', { name: 'Próximo' }).click();
await phone.getByRole('button', { name: 'Começar' }).click();
await phone.getByText('Obrigatório · 1 de 4').waitFor();
await phone.locator('textarea').fill('Simples Nacional');
await phone.getByRole('button', { name: 'Salvar e continuar' }).click();
await phone.getByText('Obrigatório · 2 de 4').waitFor();
await phone.locator('input[inputmode="decimal"]').fill('abc');
await phone.getByRole('button', { name: 'Salvar e continuar' }).click();
await phone.getByText(/Informe um valor em reais/).waitFor();
check('valor inválido mostra o erro na hora e não avança', (await counter.innerText()) === 'Obrigatório · 2 de 4');
await phone.locator('input[inputmode="decimal"]').fill('1.234,56');
await phone.getByRole('button', { name: 'Salvar e continuar' }).click();
await phone.getByText('Obrigatório · 3 de 4').waitFor();
await phone.locator('input[type="date"]').fill('2020-01-15');
await phone.getByRole('button', { name: 'Salvar e continuar' }).click();
await phone.getByText('Obrigatório · 4 de 4').waitFor();
await phone.getByRole('button', { name: 'Sim', exact: true }).click();
await phone.getByRole('button', { name: 'Escolher arquivos' }).waitFor();
check('responder "sim" pede o documento e não avança até enviar', (await counter.innerText()) === 'Obrigatório · 4 de 4' && (await phone.getByRole('button', { name: 'Pular por enquanto' }).isVisible()));
const fake = join(dir, 'falso.pdf');
writeFileSync(fake, Buffer.from('isto não é um pdf, só tem a extensão'));
await picker.setInputFiles(fake);
await phone.getByText(/PDF de verdade/).waitFor();
await phone.getByRole('button', { name: 'Descartar' }).click();
check('um arquivo falso é recusado pelo servidor com mensagem clara', true);
await picker.setInputFiles(pdf);
await phone.getByRole('button', { name: 'Continuar' }).waitFor();
await phone.getByRole('button', { name: 'Continuar' }).click();
await phone.getByRole('heading', { name: 'Obrigatórios enviados, obrigado!' }).waitFor();
check('enviar o documento conclui o item de sim/não e o fluxo obrigatório', true);
await phone.goto(link2);
await phone.getByRole('heading', { name: 'Documentos opcionais' }).waitFor();
check('com os obrigatórios prontos e nenhum opcional enviado, o link abre direto no slide dos opcionais', (await phone.locator('.dots__dot').count()) === 0 && (await slideText()).includes('Agora, se puder'));
await phone.getByRole('button', { name: 'Enviar os opcionais' }).click();
await phone.getByText('Opcional · 1 de 1').waitFor();
await phone.getByRole('button', { name: 'Não se aplica a mim' }).click();
await phone.getByRole('button', { name: 'Confirmar' }).click();
await phone.getByText(/Explique em poucas palavras/).waitFor();
await phone.getByLabel('Por que não se aplica?').fill('Não tenho observações');
await phone.getByRole('button', { name: 'Confirmar' }).click();
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('"não se aplica" exige um motivo e, acabando os itens, volta à visão geral', true);
await phone.locator('.check-row', { hasText: 'Faturamento do mês' }).click();
check('o valor salvo volta formatado em reais', (await phone.locator('input[inputmode="decimal"]').inputValue()).includes('1.234,56'));
await phone.getByRole('button', { name: 'Todos os itens' }).click();
await shot(phone, '26-cliente-segundo-pedido');

await admin.getByRole('link', { name: 'Ver solicitação' }).click();
await admin.locator('.an-badge', { hasText: 'Completa' }).first().waitFor();
const detail2 = await admin.locator('.page').innerText();
check('o detalhe mostra valor, data, sim/não e o motivo', detail2.includes('R$') && detail2.includes('15/01/2020') && detail2.includes('Sim') && detail2.includes('Não tenho observações'));

// ------------------------------------------------------------------ correção em item OPCIONAL com os obrigatórios prontos
const optionalRow = admin.locator('.rows > li.row', { hasText: 'Observações' });
await optionalRow.getByRole('button', { name: 'Pedir correção' }).click();
await optionalRow.getByLabel('O que precisa ser corrigido?').fill('Conte um pouco mais');
await optionalRow.getByRole('button', { name: 'Enviar pedido' }).click();
await optionalRow.locator('.an-badge', { hasText: 'Precisa corrigir' }).waitFor();
check('correção num opcional reabre o pedido para o escritório também', (await admin.locator('header .an-badge', { hasText: 'Em andamento' }).count()) === 1, (await admin.locator('header .an-badge').allInnerTexts()).join('|'));
await phone.goto(link2);
await phone.locator('.welcome').waitFor();
check('com correção pendente, o link pula os slides e abre na visão geral', (await phone.locator('.slide').count()) === 0);
check('o título diz que falta corrigir, não que está tudo certo', (await phone.getByRole('heading', { level: 1 }).innerText()).includes('Falta 1 correção'));
check('a barra dos obrigatórios avisa que precisa de correção', (await phone.locator('.welcome .progress-alert').innerText()).includes('Precisa de correção em 1 item') && (await phone.locator('.welcome .an-progress-danger').count()) === 1);
check('não aparece o aviso verde de "tudo o que é obrigatório foi enviado"', (await phone.getByText('Tudo o que é obrigatório foi enviado!').count()) === 0);
check('a correção do opcional aparece em destaque com o motivo', (await phone.locator('.checklist--fix').innerText()).includes('Observações') && (await phone.locator('.checklist--fix').innerText()).includes('Conte um pouco mais'));
await shot(phone, '30-cliente-correcao-opcional');
await phone.getByRole('button', { name: 'Corrigir o que foi pedido' }).click();
await phone.getByText('O escritório pediu uma correção').waitFor();
await phone.locator('textarea').fill('Sem observações extras, obrigado');
await phone.getByRole('button', { name: 'Salvar e continuar' }).click();
await phone.getByText('Tudo o que é obrigatório foi enviado!').waitFor();
check('corrigido, a barra volta ao normal e o aviso de correção some', (await phone.locator('.welcome .progress-alert').count()) === 0 && (await phone.locator('.welcome .an-progress-danger').count()) === 0);
await admin.reload();
await admin.locator('.an-badge', { hasText: 'Completa' }).first().waitFor();
check('o pedido volta a "Completa" no painel depois da correção', true);

// ------------------------------------------------------------------ aceitar tudo e concluir
check('não dá para concluir antes de revisar', await admin.getByRole('button', { name: 'Concluir solicitação' }).isDisabled());
await admin.getByRole('button', { name: 'Aceitar todos os enviados' }).click();
await admin.locator('.an-badge', { hasText: 'Aceito' }).first().waitFor();
await admin.getByRole('button', { name: 'Concluir solicitação' }).click();
await admin.locator('.done-banner').waitFor();
check('concluir fecha a solicitação', (await admin.locator('header .an-badge', { hasText: 'Concluída' }).count()) === 1);
await phone.reload();
await phone.getByRole('heading', { name: 'Pedido concluído' }).waitFor();
check('o cliente vê o pedido concluído e não tem mais o que enviar', (await phone.getByRole('button', { name: /Começar|Continuar/ }).count()) === 0);
await shot(phone, '28-cliente-concluido');

check('a página do cliente não chamou domínio externo', external.length === 0, external.join(','));
check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
