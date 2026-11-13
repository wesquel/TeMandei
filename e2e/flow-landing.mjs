/*
 * Landing page no navegador: o que ela promete (nos dois modos: cadastro aberto com planos, ou lista de fundadores), a calculadora,
 * o formulário de contato (mensagens de erro, envio, gravação no banco) e a leitura no celular.
 *
 * Pré-requisitos: `make up`, o backend (perfil local) e `make landing` (http://localhost:4300).
 * Uso:  node e2e/flow-landing.mjs     (LANDING muda o endereço; SHOTS salva capturas de tela)
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';

const LANDING = process.env.LANDING ?? 'http://localhost:4300';
const SHOTS = process.env.SHOTS;
const email = `lead-${Date.now()}@escritorio.com`;
// A página inteira segue o servidor: cadastro aberto = planos e "Fale com a gente"; cadastro fechado = oferta e lista de fundadores.
const estadoCadastro = await (await fetch(LANDING + '/api/public/cadastro')).json();
const abertoNoServidor = estadoCadastro.exigeCodigoFundador === false;
const TXT = abertoNoServidor
  ? { acao: 'Começar teste grátis', href: '/cadastrar', enviar: 'Quero conversar', ok: 'Recebemos o seu contato' }
  : { acao: 'Entrar na lista', href: '#lista', enviar: 'Quero ser fundador', ok: 'Você está na lista' };

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FALHA'}  ${name}${extra ? '  -> ' + extra : ''}`);
}

const browser = await chromium.launch();
const errors = [];
const external = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // frame-ancestors só vale por cabeçalho HTTP; o aviso do navegador sobre a meta é esperado
    if (m.type() === 'error' && !m.text().includes('frame-ancestors') && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
  });
  page.on('request', (r) => { if (!r.url().startsWith(LANDING)) external.push(r.url()); });
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

// ----------------------------------------------------------------------------- desktop
const desktop = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
watch(desktop);
await desktop.goto(LANDING + '/?utm_source=teste-e2e');
await desktop.getByRole('heading', { level: 1 }).waitFor();
check('o título diz o propósito do produto', (await desktop.getByRole('heading', { level: 1 }).innerText()).includes('Pare de cobrar documento'));
check('o título da aba e a descrição existem', (await desktop.title()).startsWith('TeMandei') && (await desktop.locator('meta[name="description"]').getAttribute('content')).length > 60);
await desktop.waitForSelector('#preco:not([data-estado])'); // o bloco de preço espera o servidor dizer qual versão mostrar
check(`a ação principal segue o servidor (${abertoNoServidor ? 'cadastro' : 'lista de fundadores'})`,
  (await desktop.getByRole('link', { name: TXT.acao }).first().getAttribute('href')) === TXT.href);
{
  const corpo = await desktop.locator('body').innerText();
  check(abertoNoServidor ? 'no cadastro aberto, a página não fala em fundador nem em lista' : 'no cadastro fechado, a página fala em fundador e em lista',
    abertoNoServidor ? !/fundador/i.test(corpo) && !corpo.includes('Entrar na lista') : corpo.includes('Quero ser fundador') && corpo.includes('Entrar na lista'));
}
const headings = await desktop.getByRole('heading', { level: 2 }).allInnerTexts();
check('as seções contam a história (vídeo, problema, passos, o que muda, conta, segurança, preço, perguntas, lista)', headings.length === 9, `${headings.length} títulos`);
{
  // o vídeo é um arquivo do próprio site, só baixa quando a pessoa toca em reproduzir e a capa também é nossa
  const video = desktop.locator('#video video');
  check('a seção de vídeo tem o teaser hospedado aqui, sem baixar antes do toque (preload=none) e com capa própria',
    (await video.getAttribute('preload')) === 'none' && (await video.getAttribute('poster')) === 'assets/video/teaser-capa.jpg' && (await video.locator('source').getAttribute('src')) === 'assets/video/teaser.mp4');
  check('o link do passo a passo completo vai ao YouTube em outra aba, sem carregar nada de lá',
    (await desktop.getByRole('link', { name: /passo a passo completo/ }).getAttribute('href')) === 'https://www.youtube.com/watch?v=yuId45dIIuI' && external.length === 0, external.join(','));
}
await shot(desktop, '40-landing');
check('os cards de funcionalidades dizem a verdade: tudo "Disponível" e nada "Chegando"',
  (await desktop.locator('#o-que-muda .an-badge', { hasText: 'Disponível' }).count()) === 6 && (await desktop.getByText('Chegando').count()) === 0);
check('nenhum texto da página promete "a caminho" para o que já existe', !(await desktop.locator('body').innerText()).includes('estão a caminho'));
const scrollY = () => desktop.evaluate(() => Math.round(window.scrollY));
const untilTop = async () => { for (let i = 0; i < 40; i++) { if ((await scrollY()) === 0) return true; await desktop.waitForTimeout(100); } return false; };
await desktop.locator('footer').scrollIntoViewIfNeeded();
await desktop.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
await desktop.waitForTimeout(700);
check('a página está no fim antes de voltar ao topo', (await scrollY()) > 3000);
await desktop.getByRole('link', { name: 'Voltar ao topo', exact: true }).click();
check('"Voltar ao topo" no rodapé leva ao topo de verdade (scrollY = 0)', await untilTop(), `scrollY=${await scrollY()}`);
await desktop.evaluate(() => window.scrollTo({ top: 2500, behavior: 'instant' }));
await desktop.waitForTimeout(300);
await desktop.getByRole('link', { name: 'TeMandei, voltar ao topo' }).click();
check('a marca no cabeçalho também volta ao topo de verdade', await untilTop(), `scrollY=${await scrollY()}`);

// calculadora: 80 x (3 x 5 + 10) / 60 = 33 h; 200 clientes = 83 h
check('a calculadora parte do exemplo de 33 horas por mês', (await desktop.locator('#calc-horas').innerText()).startsWith('33'));
check('os controles da calculadora são sliders, com o valor e a unidade ao lado do título',
  (await desktop.locator('#calc input[type=range]').count()) === 5 && (await desktop.locator('#calc input[type=number]').count()) === 0
  && (await desktop.locator('#calc-clientes-valor').innerText()) === '80 clientes' && (await desktop.locator('#calc-hora-valor').innerText()).includes('60'));
await desktop.locator('#calc-clientes').fill('200');
check('a calculadora recalcula ao mexer no slider (e o valor ao lado acompanha)',
  (await desktop.locator('#calc-horas').innerText()).startsWith('83') && (await desktop.locator('#calc-reais').innerText()).includes('60')
  && (await desktop.locator('#calc-clientes-valor').innerText()) === '200 clientes');
// pelo teclado: foco no slider e setas mudam de passo em passo (5 em 5 nos clientes), e Home/End vão às pontas
await desktop.locator('#calc-clientes').focus();
await desktop.keyboard.press('ArrowRight');
check('as setas do teclado movem o slider um passo', (await desktop.locator('#calc-clientes').inputValue()) === '205');
await desktop.keyboard.press('Home');
check('Home leva ao mínimo e o leitor de tela ouve a unidade', (await desktop.locator('#calc-clientes').inputValue()) === '5'
  && (await desktop.locator('#calc-clientes').getAttribute('aria-valuetext')) === '5 clientes');
await desktop.locator('#calc-cobrancas').fill('0');
await desktop.locator('#calc-organizar').fill('0');
check('a calculadora chega a zero horas sem quebrar', (await desktop.locator('#calc-horas').innerText()).startsWith('0')
  && (await desktop.locator('#calc-cobrancas-valor').innerText()) === 'nenhuma');
await desktop.locator('#calc-clientes').fill('80');
await desktop.locator('#calc-cobrancas').fill('3');
await desktop.locator('#calc-organizar').fill('10');

// perguntas: abrir e fechar
const first = desktop.locator('.faq details').first();
await first.locator('summary').click();
check('as perguntas abrem e mostram a resposta', await first.evaluate((el) => el.open));

// formulário: erros de preenchimento
const send = desktop.getByRole('button', { name: TXT.enviar });
await send.click();
check('sem nome, pede o nome', (await desktop.locator('#waitlist-erro').innerText()) === 'Informe o seu nome.');
await desktop.locator('#w-nome').fill('Ana Souza');
await desktop.locator('#w-email').fill('isto-nao-e-email');
await send.click();
check('e-mail inválido é recusado antes de enviar', (await desktop.locator('#waitlist-erro').innerText()).includes('e-mail válido'));
await desktop.locator('#w-email').fill(email);
await send.click();
check('sem a equipe, pede a equipe', (await desktop.locator('#waitlist-erro').innerText()).includes('equipe'));
await desktop.locator('#w-equipe').selectOption('DE_2_A_5');
await desktop.locator('#w-clientes').selectOption('DE_51_A_150');
await desktop.getByLabel('WhatsApp', { exact: true }).check();
await desktop.getByLabel('Planilha de controle').check();
await send.click();
check('sem aceitar o uso dos dados, não envia', (await desktop.locator('#waitlist-erro').innerText()).includes('aceite que usemos'));

// envio de verdade
await desktop.getByLabel(/Aceito que usem/).check();
await send.click();
await desktop.locator('#waitlist-ok').waitFor({ state: 'visible' });
check('ao enviar, a página confirma o contato', (await desktop.locator('#waitlist-ok').innerText()).includes(TXT.ok));
check('o formulário some depois de enviar', await desktop.locator('#waitlist').isHidden());
await shot(desktop, '41-landing-lista-ok');

const row = execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'temandei', '-At', '-c',
  `select tamanho_equipe || '|' || faixa_clientes || '|' || array_to_string(como_cobra, ',') || '|' || coalesce(origem, '') from lista_espera where email = '${email}'`],
  { encoding: 'utf8' }).trim();
check('a inscrição ficou gravada com as respostas e a origem', row === 'DE_2_A_5|DE_51_A_150|WHATSAPP,PLANILHA|teste-e2e', row);
check('a página não chamou nenhum domínio externo', external.length === 0, external.join(','));

// ------------------------------------------------------------- preço: oferta de fundador ou planos
// Quem decide é o servidor (cadastro fechado = fundador; aberto = planos), e dá para forçar no front (?precos=...).
async function abrirPreco(query) {
  await desktop.goto(`${LANDING}/${query}#preco`);
  await desktop.waitForSelector('#preco:not([data-estado])');
  return {
    fundador: await desktop.locator('[data-preco-modo="fundador"]').isVisible(),
    planos: await desktop.locator('[data-preco-modo="planos"]').isVisible(),
    cartoes: await desktop.locator('.plan-card').count(),
    dias: await desktop.locator('[data-dias-gratis]').evaluateAll((els) => [...new Set(els.map((e) => e.textContent))].join(',')),
    // a página inteira troca junto com o preço: botão do cabeçalho e seção de contato/lista
    cta: (await desktop.locator('.site-header__actions .an-btn').innerText()).trim(),
    ctaHref: await desktop.locator('.site-header__actions .an-btn').getAttribute('href'),
    contato: (await desktop.locator('#lista-titulo').innerText()).trim(),
  };
}
const automatico = await abrirPreco('');
check(`o preço segue o servidor (${abertoNoServidor ? 'cadastro aberto: planos' : 'cadastro fechado: oferta de fundador'})`,
  abertoNoServidor ? automatico.planos && !automatico.fundador && automatico.cartoes >= 3 : automatico.fundador && !automatico.planos);
const planos = await abrirPreco('?precos=planos');
check('?precos=planos mostra os três planos, sem a oferta de fundador, e o teste grátis vira 14 dias', planos.planos && !planos.fundador && planos.cartoes >= 3 && planos.dias === '14', JSON.stringify(planos));
const primeiro = await desktop.locator('.plan-card').first().innerText();
check('os planos vêm da tabela: nome, preço e limites do Essencial', primeiro.includes('Essencial') && primeiro.includes('R$') && primeiro.includes('49') && primeiro.includes('50 clientes') && primeiro.includes('5 GB'), primeiro.replace(/\s+/g, ' '));
check('cada plano leva ao cadastro', (await desktop.locator('.plan-card a').first().getAttribute('href')) === '/cadastrar');
check('no modo planos a página toda é do cadastro aberto (botão do topo e seção "Fale com a gente")',
  planos.cta === 'Começar teste grátis' && planos.ctaHref === '/cadastrar' && planos.contato.startsWith('Prefere conversar'), JSON.stringify(planos));
const fundador = await abrirPreco('?precos=fundador');
check('?precos=fundador mostra a oferta de fundador e o teste grátis de 30 dias', fundador.fundador && !fundador.planos && fundador.dias === '30', JSON.stringify(fundador));
check('no modo fundador a página toda volta à lista de fundadores (botão do topo e seção da lista)',
  fundador.cta === 'Entrar na lista' && fundador.ctaHref === '#lista' && fundador.contato.startsWith('Entre na lista'), JSON.stringify(fundador));
await desktop.goto(LANDING + '/');

// -------------------------------------------------------------------------------- celular
const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true })).newPage();
watch(phone);
await phone.goto(LANDING);
await phone.getByRole('heading', { level: 1 }).waitFor();
await phone.evaluate(() => document.querySelectorAll('.reveal').forEach((e) => e.classList.add('is-visible')));
await phone.waitForTimeout(700);
const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
check('a landing não estoura a largura no celular', !overflow);
check('no celular, a ação principal continua à vista no topo', await phone.getByRole('link', { name: TXT.acao }).first().isVisible());
await shot(phone, '42-landing-celular');

// ---------------------------------------------------------- quem já está logado vai direto ao painel
if (!abertoNoServidor) {
  console.log("      (cadastro fechado neste backend: a parte de quem já tem sessão é pulada; ela cadastra um escritório sem código)");
} else {
  const member = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const memberPage = await member.newPage();
  await memberPage.goto(LANDING);
  await memberPage.getByRole('heading', { level: 1 }).waitFor();
  const xsrf = (await member.cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
  const registered = await member.request.post(LANDING + '/api/auth/register', {
    headers: { 'X-XSRF-TOKEN': xsrf },
    data: { nomeEscritorio: 'Escritório da Landing', nome: 'Ana Souza', email: `adm-${Date.now()}@teste.com`, senha: 'Cafe-com-leite-2026' },
  });
  check('o cadastro pelo mesmo endereço da landing funciona (mesma origem)', registered.status() === 201, String(registered.status()));
  await memberPage.goto(LANDING);
  await memberPage.waitForURL('**/hoje');
  await memberPage.locator('.an-sidebar').waitFor();
  check('quem já tem sessão é levado ao painel "Hoje" em vez de ler a landing', memberPage.url().endsWith('/hoje'));
}

check('sem erros no console do navegador', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram`);
process.exit(failed.length ? 1 : 0);
