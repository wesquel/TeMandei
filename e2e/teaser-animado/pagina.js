/* Roda dentro da página: quadro(t) deixa o cenário exatamente como deve estar no instante t (segundos). Função pura de t: nada de estado entre quadros. */
const T = window.T;
const $ = (id) => document.getElementById(id);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const pr = (t, a, b) => clamp((t - a) / (b - a));
const eio = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const eo = (x) => 1 - Math.pow(1 - x, 3);
const eb = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const lerp = (a, b, x) => a + (b - a) * x;
const tf = (el, x = 0, y = 0, r = 0, s = 1, ox = 0, oy = 0) => el.setAttribute('transform', `translate(${x} ${y}) rotate(${r}) scale(${s}) translate(${-ox} ${-oy})`);
const op = (el, o) => { el.style.opacity = o; el.style.display = o <= 0.002 ? 'none' : ''; };
const mostra = (el, sim) => { el.style.display = sim ? '' : 'none'; };
/** 0→1 no começo de [a,b], 1→0 no fim; f = duração das bordas */
const jan = (t, a, b, f = 0.3) => Math.min(pr(t, a, a + f), 1 - pr(t, b - f, b));

const LEG = [
  [T.c1[0], T.c1[1], '', 'Fim de mês: correndo atrás de documento no WhatsApp'],
  [T.c2[0], T.c2[1], '1', 'Você pede os documentos por um link'],
  [T.c3[0], T.c3[1], '2', 'O cliente abre no celular, por um link seguro'],
  [T.c4[0], T.c4[1], '2', 'Ele envia cada documento e vê o que falta'],
  [T.c5[0], T.c5[1], '', 'Quem esquece recebe um lembrete por e-mail'],
  [T.c6[0], T.c6[1], '3', 'Você recebe tudo organizado em um ZIP'],
  [T.c7[0], T.c7[1], '', 'Modelos prontos: use com um clique'],
  [T.c8[0], T.c8[1], '', 'Crie o seu com itens prontos da biblioteca'],
  [T.c9[0], T.c9[1], '', 'Convide a equipe pelo e-mail'],
  [T.c10[0], T.c10[1], '', 'Trazer os clientes é só importar a planilha'],
  [T.c11[0], T.c11[1], '', 'Não é para você? Cancele e leve os seus arquivos'],
];
let legAtual = -1;
function legenda(t) {
  const el = $('leg');
  const k = LEG.findIndex(([a, b]) => t >= a && t < b);
  if (k !== legAtual) {
    legAtual = k;
    el.className = k >= 0 && LEG[k][2] === '' ? 'c' : '';
    el.innerHTML = k < 0 ? '' : (LEG[k][2] ? `<div class="n">${LEG[k][2]}</div>` : '') + `<div class="t">${LEG[k][3]}</div>`;
  }
  if (k < 0) { el.style.opacity = 0; return; }
  const [a, b] = LEG[k];
  el.style.opacity = k === 0 ? Math.min(1, pr(t, 0, 0.5), 1 - pr(t, b - 0.3, b)) : jan(t, a, b, 0.3);
  el.style.transform = `translateY(${(1 - eo(pr(t, a, a + 0.45))) * 24}px)`;
}

/** variante de expressão: mostra só a pedida; piscadinha nas de olhos abertos */
function expr(wrap, nome, t, fase = 0) {
  for (const v of wrap.children) {
    if (!v.classList.contains('v')) continue;
    const ativo = v.dataset.e === nome;
    v.style.display = ativo ? '' : 'none';
    if (ativo && nome !== 'feliz') {
      const o = v.querySelector('#olhos');
      const c = (t + fase) % 3.6;
      const k = c < 0.16 ? Math.max(0.1, Math.abs(c - 0.08) / 0.08) : 1;
      if (o) o.setAttribute('transform', `translate(0 163) scale(1 ${k}) translate(0 -163)`);
    }
  }
}
const bloco = (tx, s) => `translate(${tx} 0) translate(540 1380) scale(${s}) translate(-540 -1380)`;
const noBloco = (x, y, s, tx) => [tx + 540 + (x - 540) * s, 1380 + (y - 1380) * s];
const bez = (p0, p1, p2, u) => [(1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * p1[0] + u * u * p2[0], (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * p1[1] + u * u * p2[1]];
const bezD = (p0, p1, p2, u) => [2 * (1 - u) * (p1[0] - p0[0]) + 2 * u * (p2[0] - p1[0]), 2 * (1 - u) * (p1[1] - p0[1]) + 2 * u * (p2[1] - p1[1])];

/** sacode o aparelho por ~0,35 s a partir de t0 */
const vibra = (t, instantes) => {
  for (const t0 of instantes) { const d = t - t0; if (d >= 0 && d < 0.35) return Math.sin(d * 75) * 5 * (1 - d / 0.35); }
  return 0;
};

function cenaEscritorio(t) {
  const vis = Math.max(jan(t, -1, T.c2[1] + 0.4, 0.4), jan(t, T.c6[0] - 0.4, T.c11[1] + 0.4, 0.4));
  op($('esc'), vis);
  if (vis <= 0) return;
  const p = eio(pr(t, T.desloca1, T.desloca1 + 0.7));
  const s = lerp(1, 0.78, p), tx = lerp(0, -250, p);
  $('esc-ana').setAttribute('transform', bloco(tx, s));
  $('esc-lap').setAttribute('transform', bloco(tx, s));

  // Ana: cansada → normal ao abrir o TeMandei → aliviada
  let e = 'feliz';
  if (t < T.anaNormal) e = 'cansada'; else if (t < T.criada) e = 'normal'; else if (t < T.c6[0] - 0.5) e = 'feliz'; else if (t < T.anaFeliz) e = 'normal';
  const wrap = $('ana-w');
  expr(wrap, e, t);
  const balanco = Math.sin(t * 1.7) * (e === 'cansada' ? 1.6 : 0.8) + (e === 'cansada' ? 2.5 : 0);
  wrap.setAttribute('transform', `translate(190 540) scale(1.7) translate(200 520) rotate(${balanco}) translate(-200 -520)`);
  // braço levantado (cena 6)
  const pb = eo(pr(t, T.anaBraco, T.anaBraco + 0.6));
  mostra($('ana-braco'), pb > 0 && t > T.c6[0] - 0.5 && t < T.c6[1] + 0.1);
  if (pb > 0) {
    const acena = pb >= 1 ? Math.sin((t - T.anaBraco - 0.6) * 9) * 14 : 0;
    const hx = lerp(330, 352, pb) + acena, hy = lerp(420, 140, pb);
    const l = $('ana-braco-l'); l.setAttribute('x2', hx); l.setAttribute('y2', hy);
    const m = $('ana-mao'); m.setAttribute('cx', hx); m.setAttribute('cy', hy);
  }
  // logo na tampa do notebook só depois do alívio
  mostra($('lid-logo'), t >= T.lid); mostra($('lid-ponto'), t < T.lid);
  if (t >= T.lid) { const k = eb(pr(t, T.lid, T.lid + 0.5)); tf($('lid-logo'), 180 + 60 * (1 - k), 90 + 60 * (1 - k), 0, k); }

  // mensagens e celular (cena 1)
  const saida = pr(t, 5.0, 5.6);
  T.pop.forEach((pt, k) => {
    const el = $('b' + k), w = Number(el.dataset.w);
    const q = eb(pr(t, pt, pt + 0.45));
    const base = [[640, 650, 4], [660, 790, -3], [600, 930, 3], [90, 850, -4]][k];
    const flut = Math.sin(t * 2 + k * 1.7) * 5;
    op(el, (t >= pt ? 1 : 0) * (1 - saida));
    tf(el, base[0] + w / 2 + eo(saida) * 700, base[1] + 46 + flut, base[2], Math.max(0.01, q), w / 2, 46);
  });
  const f1 = $('fone1');
  op(f1, 1 - pr(t, 5.0, 5.5));
  tf(f1, 820, 1180, -12 + vibra(t, T.pop), 1);
  const n = T.pop.filter((x) => t >= x).length;
  mostra($('fone1-badge'), n > 0);
  $('fone1-n').textContent = String(n);
  $('fone1-badge').setAttribute('transform', 'translate(140 10)');

  // cartão da solicitação (cena 2)
  const c2 = $('card2');
  const entra = eo(pr(t, T.card2, T.card2 + 0.5)), sai = eo(pr(t, T.saiLink[0], T.saiLink[1]));
  op(c2, entra * (1 - sai));
  tf(c2, 770 + (1 - entra) * 90 + sai * 140, 910 - sai * 90, 0, 1 - sai * 0.15, 240, 310);
  if (entra > 0) {
    const nome = 'Marta · Salão Bela Vista';
    const k = Math.floor(clamp((t - T.digita) * 18, 0, nome.length));
    $('c2-cliente').textContent = nome.slice(0, k);
    const cur = $('c2-caret');
    const largura = $('c2-cliente').getComputedTextLength ? $('c2-cliente').getComputedTextLength() : 0;
    cur.setAttribute('x', 46 + largura + 3);
    mostra(cur, t >= T.digita - 0.1 && t < T.modelo && Math.floor(t * 3) % 2 === 0);
    const q = eb(pr(t, T.modelo, T.modelo + 0.35));
    const mod = $('c2-modelo'); op(mod, t >= T.modelo ? 1 : 0); tf(mod, 40, 288, 0, Math.max(0.01, q), 40, 288);
    T.itens.forEach((ti, i) => { const el = $('c2-item' + i); op(el, pr(t, ti, ti + 0.25)); tf(el, 0, (1 - pr(t, ti, ti + 0.25)) * 8); });
    const pulso = Math.max(0, 1 - Math.abs(t - T.clique) / 0.14);
    tf($('c2-botao'), 240, 545, 0, 1 - 0.05 * pulso, 240, 545);
    const ok = pr(t, T.criada, T.criada + 0.25);
    op($('c2-ok'), ok);
    tf($('c2-ok-c'), 240, 230, 0, Math.max(0.01, eb(pr(t, T.criada + 0.05, T.criada + 0.5))));
  }
}

function cenaSalao(t) {
  const vis = jan(t, T.c2[1] - 0.2, T.c5[1] + 0.1, 0.45);
  op($('sal'), vis);
  const p = eio(pr(t, T.desloca2, T.desloca2 + 0.7));
  const s = lerp(1, 0.78, p), tx = lerp(0, -250, p);
  $('sal-marta').setAttribute('transform', bloco(tx, s));
  $('sal-fundo').setAttribute('transform', `translate(${-60 * p} 0)`);

  let e = 'normal';
  if (t >= T.martaFeliz && t < T.envio) e = 'feliz';
  if (t >= T.esqueci[0] && t < T.esqueci[1]) e = 'esqueci';
  if (t >= T.martaFeliz2) e = 'feliz';
  const w = $('marta-w');
  expr(w, e, t, 1.3);
  const bal = Math.sin(t * 1.5 + 1) * 0.9;
  w.setAttribute('transform', `translate(190 400) scale(1.7) translate(200 520) rotate(${bal}) translate(-200 -520)`);

  // celular: vibra, mostra o aviso, abre o link, depois a tela de envio
  const f = $('fone2');
  tf(f, 400, 880);
  const rot = vibra(t, [T.vibra, T.vibra + 0.3]);
  $('fone2-giro').setAttribute('transform', `rotate(${rot} 130 240)`);
  mostra($('fone2-lock'), t < T.boas);
  mostra($('fone2-boas'), t >= T.boas && t < T.envio);
  mostra($('fone2-envio'), t >= T.envio);
  const b = eo(pr(t, T.banner, T.banner + 0.4));
  $('fone2-banner').setAttribute('transform', `translate(0 ${lerp(-100, 190, b)})`);
  const tq = pr(t, T.toque, T.toque + 0.3);
  const toque = $('fone2-toque'); toque.setAttribute('r', 8 + tq * 44); toque.setAttribute('opacity', tq > 0 && tq < 1 ? 0.35 * (1 - tq) : 0);
  toque.setAttribute('cy', 206);

  // aviãozinho do link, vindo da esquerda
  const u = eo(pr(t, T.aviao[0], T.aviao[1]));
  const av = $('aviao');
  mostra(av, t >= T.aviao[0] && t < T.aviao[1]);
  if (t >= T.aviao[0] && t < T.aviao[1]) {
    const p0 = [-120, 380], p1 = [260, 140], p2 = [530, 985];
    const [x, y] = bez(p0, p1, p2, u), [dx, dy] = bezD(p0, p1, p2, u);
    tf(av, x, y, Math.atan2(dy, dx) * 180 / Math.PI + 18, lerp(0.9, 0.4, u));
  }
  const fl = pr(t, T.aviao[1], T.aviao[1] + 0.45);
  const flash = $('flash'); mostra(flash, fl > 0 && fl < 1);
  flash.setAttribute('cx', 530); flash.setAttribute('cy', 1010); flash.setAttribute('r', 20 + fl * 110); flash.setAttribute('opacity', 1 - fl); flash.setAttribute('stroke-width', 8 * (1 - fl) + 1);

  // balão de fala da Marta e cadeado ("sem senha")
  const fa = $('fala');
  const qf = jan(t, T.fala[0], T.fala[1], 0.35);
  op(fa, qf);
  tf(fa, 855, 550 + (1 - qf) * 12, 0, Math.max(0.01, eb(pr(t, T.fala[0], T.fala[0] + 0.4))), 165, 130);
  const ss = $('sem-senha');
  const qs = jan(t, T.semSenha[0], T.semSenha[1], 0.4);
  op(ss, qs);
  tf(ss, 830, 930, 0, Math.max(0.01, eb(pr(t, T.semSenha[0], T.semSenha[0] + 0.5))));

  // cena 4: cartão com a lista de documentos
  const c = $('card45');
  const ent = eo(pr(t, T.card45, T.card45 + 0.5));
  op(c, ent * (1 - pr(t, T.c5[1] - 0.4, T.c5[1] + 0.1)));
  tf(c, 530 + (1 - ent) * 90, 640);
  const fim = T.docs.map(([, b2]) => t >= b2);
  fim.forEach((ok, k) => {
    const q = eb(pr(t, T.docs[k][1], T.docs[k][1] + 0.35));
    $('c45-r' + k + '-c').setAttribute('fill', ok ? '#1F9D63' : '#CDD2F8');
    $('c45-r' + k + '-v').setAttribute('opacity', ok ? 1 : 0);
    // folha de pagamento (linha 3) pisca enquanto falta
    const pende = !ok && k === 2 && t > T.docs[1][1] + 0.6;
    $('c45-r' + k).setAttribute('transform', pende ? `translate(${Math.sin(t * 14) * 2.5} 0)` : '');
    $('fone2-ok' + k).style.display = ok ? '' : 'none';
    const cc = $('c45-r' + k + '-c'); cc.setAttribute('r', 18 * (ok ? Math.max(1, q) : 1));
  });
  const feitos = fim.filter(Boolean).length;
  $('c45-prog').textContent = feitos === 3 ? 'Tudo enviado' : `${feitos} de 3 enviados`;
  $('c45-prog').setAttribute('fill', feitos === 3 ? '#1F9D63' : '#565A74');
  $('c45-barra').setAttribute('width', 424 * (feitos / 3));
  // documentos voando do celular até a linha
  T.docs.forEach(([a, b2], k) => {
    const el = $('doc' + k);
    const voa = t >= a && t < b2;
    mostra(el, voa);
    if (voa) {
      const u2 = eio(pr(t, a, b2));
      const ini = noBloco(530, 1050, s, tx), fimP = [530 + 410, 640 + 124 + k * 84];
      const ctl = [lerp(ini[0], fimP[0], 0.3), Math.min(ini[1], fimP[1]) - 120];
      const [x, y] = bez(ini, ctl, fimP, u2);
      tf(el, x, y, lerp(-12, 6, u2), lerp(0.55, 0.3, u2));
      el.style.opacity = u2 > 0.88 ? (1 - u2) / 0.12 : 1;
    }
  });

  // cena 5: "no dia seguinte" e o lembrete por e-mail
  const pd = $('pill-dia');
  const qd = jan(t, T.diaSeguinte[0], T.diaSeguinte[1], 0.35);
  op(pd, qd); tf(pd, 100, 540 - (1 - qd) * 20, 0, 1);
  const m = $('mail');
  const qm = jan(t, T.lembrete[0], T.lembrete[1], 0.4);
  op(m, qm);
  tf(m, 530, lerp(260, 456, eb(pr(t, T.lembrete[0], T.lembrete[0] + 0.5))), 0, 1);
  const sw = t > T.lembrete[0] + 0.3 && t < T.lembrete[0] + 1.3 ? Math.sin((t - T.lembrete[0]) * 24) * 14 * (1 - (t - T.lembrete[0] - 0.3)) : 0;
  $('mail-sino').setAttribute('transform', `translate(70 75) rotate(${sw})`);
}

function cenaFecho(t) {
  const vis = jan(t, T.fecho[0] - 0.2, T.total + 1, 0.5);
  op($('fin'), vis);
  if (vis <= 0) return;
  const it = (id, a, y0 = 30) => { const q = eo(pr(t, a, a + 0.5)); const el = $(id); op(el, q); tf(el, 0, (1 - q) * y0); };
  const lg = $('fin-logo'); const ql = Math.max(0.01, eb(pr(t, T.fecho[0], T.fecho[0] + 0.5)));
  op(lg, pr(t, T.fecho[0], T.fecho[0] + 0.3)); tf(lg, 540, 440, 0, ql, 0, 0);
  it('fin-t1', T.fecho[1]); it('fin-t2', T.fecho[2]); it('fin-url', T.fecho[3]);
  const rise = (1 - eo(pr(t, T.fecho[0] + 0.1, T.fecho[0] + 0.8))) * 260;
  const a = $('fin-ana'), m = $('fin-marta');
  tf(a, 0, rise); tf(m, 0, rise);
  const ac = pr(t, T.aceno, T.aceno + 0.4);
  const sA = Math.sin((t - T.aceno) * 10) * 26 * ac, sB = Math.sin((t - T.aceno) * 10 + 1.6) * 26 * ac;
  const ay = rise + 1400 - 20 * ac, ax = 450 + sA;
  $('fin-ba').setAttribute('x2', ax); $('fin-ba').setAttribute('y2', ay + (1 - ac) * 120); $('fin-ba').setAttribute('y1', 1560 + rise);
  $('fin-ma').setAttribute('cx', ax); $('fin-ma').setAttribute('cy', ay + (1 - ac) * 120);
  $('fin-bm').setAttribute('x2', 590 + sB); $('fin-bm').setAttribute('y2', ay + (1 - ac) * 120); $('fin-bm').setAttribute('y1', 1560 + rise);
  $('fin-mm').setAttribute('cx', 590 + sB); $('fin-mm').setAttribute('cy', ay + (1 - ac) * 120);
}

function cenaSeis(t) {
  const c = $('card6');
  const ent = eo(pr(t, T.card6, T.card6 + 0.5));
  op(c, ent * (1 - pr(t, T.c6[1] - 0.3, T.c6[1] + 0.3)));
  tf(c, 530 + (1 - ent) * 90, 600);
  if (ent <= 0) { mostra($('zip'), false); for (let k = 0; k < 8; k++) mostra($('fa' + k), false); return; }
  const pulsoA = Math.max(0, 1 - Math.abs(t - T.aceitar) / 0.14), pulsoZ = Math.max(0, 1 - Math.abs(t - T.zipBotao) / 0.14);
  tf($('c6-aceitar'), 130, 505, 0, 1 - 0.05 * pulsoA, 130, 505);
  tf($('c6-zipb'), 350, 505, 0, 1 - 0.05 * pulsoZ, 350, 505);
  let ok = 0;
  T.aceitos.forEach((a, k) => {
    const feito = t >= a; if (feito) ok++;
    $('c6-chipf' + k).setAttribute('fill', feito ? '#DDF5E8' : '#E6E8FB');
    const tx = $('c6-chipt' + k); tx.textContent = feito ? 'Aceito' : 'Enviado'; tx.setAttribute('fill', feito ? '#1F9D63' : '#0013B7');
    const q = eb(pr(t, a, a + 0.3)); tf($('c6-chip' + k), 378, 31, 0, feito ? Math.max(1, q) : 1, 378, 31);
  });
  $('c6-prog').textContent = ok === 3 ? '3 de 3 ✓' : `${ok} de 3`;
  const barra = pr(t, T.aceitos[0], T.aceitos[2] + 0.3);
  $('c6-barra').setAttribute('width', 424 * barra);
  // ZIP sobe e solta faíscas
  const z = $('zip');
  const ti = t - T.zip;
  mostra(z, ti >= 0);
  if (ti >= 0) {
    const q = Math.max(0.01, eb(pr(t, T.zip, T.zip + 0.45)));
    const y = lerp(560, 410, eo(pr(t, T.zip, T.zip + 1.4))) + Math.sin(t * 3) * 6;
    tf(z, 770, y, Math.sin(t * 2.2) * 3, q);
    op(z, 1 - pr(t, T.c6[1] - 0.3, T.c6[1] + 0.3));
  }
  for (let k = 0; k < 8; k++) {
    const f = $('fa' + k), u = pr(t, T.zip, T.zip + 0.9);
    mostra(f, u > 0 && u < 1);
    if (u > 0 && u < 1) {
      const ang = (k / 8) * Math.PI * 2 + 0.3, d = eo(u) * 170;
      f.setAttribute('cx', 770 + Math.cos(ang) * d); f.setAttribute('cy', 470 + Math.sin(ang) * d); f.setAttribute('r', 10 * (1 - u)); f.setAttribute('opacity', 1 - u);
    }
  }
}

/** cena 7: os modelos já vêm prontos; um clique em "Usar este modelo" cria a cópia */
function cenaModelos(t) {
  const c = $('cardM');
  const ent = eo(pr(t, T.cardM, T.cardM + 0.5));
  const sai = pr(t, T.c7[1] - 0.2, T.c7[1] + 0.3);
  op(c, ent * (1 - sai));
  if (ent <= 0 || sai >= 1) return;
  tf(c, 530 + (1 - ent) * 90, 600);
  T.modelosLinhas.forEach((a, k) => {
    const q = eo(pr(t, a, a + 0.3));
    const el = $('cm-r' + k); op(el, q); tf(el, 0, (1 - q) * 14);
  });
  const pulso = Math.max(0, 1 - Math.abs(t - T.cliqueM) / 0.14);
  tf($('cm-usar'), 363, 243, 0, 1 - 0.06 * pulso, 363, 243);
  mostra($('cm-sel'), t >= T.cliqueM);
  const ok = pr(t, T.copiaM, T.copiaM + 0.3);
  const toast = $('cm-toast'); op(toast, ok); tf(toast, 0, (1 - ok) * 16);
}

/** cena 8: criar o seu modelo; itens da biblioteca entram um a um e mais um é digitado */
function cenaCriar(t) {
  const c = $('cardC');
  const ent = eo(pr(t, T.cardC, T.cardC + 0.5));
  const sai = pr(t, T.c8[1] - 0.25, T.c8[1] + 0.2);
  op(c, ent * (1 - sai));
  if (ent <= 0 || sai >= 1) return;
  tf(c, 530 + (1 - ent) * 90, 600);
  T.itensC.forEach((a, k) => {
    const q = eo(pr(t, a, a + 0.3));
    const el = $('cc-i' + k); op(el, q); tf(el, 0, (1 - q) * 12);
  });
  const texto = 'Comprovante de despesas';
  const digitando = t >= T.digitaC[0] && t < T.itemDigitado;
  const n = Math.floor(clamp((t - T.digitaC[0]) / (T.digitaC[1] - T.digitaC[0]), 0, 1) * texto.length);
  $('cc-digita').textContent = digitando ? texto.slice(0, n) : '';
  mostra($('cc-vazio'), !digitando);
  const caret = $('cc-caret');
  const largura = $('cc-digita').getComputedTextLength ? $('cc-digita').getComputedTextLength() : 0;
  caret.setAttribute('x', 46 + largura + 3);
  mostra(caret, digitando && Math.floor(t * 4) % 2 === 0);
  const q4 = eo(pr(t, T.itemDigitado, T.itemDigitado + 0.3));
  const el4 = $('cc-i3'); op(el4, q4); tf(el4, 0, (1 - q4) * 12);
  const pulso = Math.max(0, 1 - Math.abs(t - T.cliqueC) / 0.14);
  tf($('cc-botao'), 240, 583, 0, 1 - 0.05 * pulso, 240, 583);
  const ok = pr(t, T.criadoC, T.criadoC + 0.25);
  op($('cc-ok'), ok);
  tf($('cc-ok-c'), 240, 230, 0, Math.max(0.01, eb(pr(t, T.criadoC + 0.05, T.criadoC + 0.5))));
}

/** cena 9: convidar a equipe; o e-mail é digitado, o papel escolhido e a pessoa aparece na lista */
function cenaEquipe(t) {
  const c = $('cardE');
  const ent = eo(pr(t, T.cardE, T.cardE + 0.5));
  const sai = pr(t, T.c9[1] - 0.25, T.c9[1] + 0.2);
  op(c, ent * (1 - sai));
  if (ent <= 0 || sai >= 1) return;
  tf(c, 530 + (1 - ent) * 90, 600);
  const email = 'carlos@escritorio.com';
  const n = Math.floor(clamp((t - T.digitaE[0]) / (T.digitaE[1] - T.digitaE[0]), 0, 1) * email.length);
  $('ce-email').textContent = email.slice(0, n);
  const caret = $('ce-caret');
  const largura = $('ce-email').getComputedTextLength ? $('ce-email').getComputedTextLength() : 0;
  caret.setAttribute('x', 46 + largura + 3);
  mostra(caret, t >= T.digitaE[0] - 0.1 && t < T.papelE && Math.floor(t * 4) % 2 === 0);
  mostra($('ce-escolha'), t < T.papelE);
  const qp = eb(pr(t, T.papelE, T.papelE + 0.35));
  const papel = $('ce-papel'); op(papel, t >= T.papelE ? 1 : 0); tf(papel, 40, 319, 0, Math.max(0.01, qp), 40, 319);
  const pulso = Math.max(0, 1 - Math.abs(t - T.cliqueE) / 0.14);
  tf($('ce-botao'), 240, 403, 0, 1 - 0.05 * pulso, 240, 403);
  const qn = eo(pr(t, T.conviteE, T.conviteE + 0.35));
  const nova = $('ce-nova'); op(nova, qn); tf(nova, 0, (1 - qn) * 16);
}

/** cena 10: a planilha cai na área de importação, os clientes aparecem e o botão confirma */
function cenaSete(t) {
  const c = $('card7');
  const ent = eo(pr(t, T.card7, T.card7 + 0.5));
  const sai = pr(t, T.c10[1] - 0.2, T.c10[1] + 0.3);
  op(c, ent * (1 - sai));
  if (ent <= 0 || sai >= 1) return;
  tf(c, 530 + (1 - ent) * 90, 600);
  // a planilha vem de cima, à direita, e pousa na área de soltar
  const u = eo(pr(t, T.arq[0], T.arq[1]));
  const arq = $('c7-arq');
  mostra(arq, t >= T.arq[0]);
  tf(arq, lerp(330, 125, u), lerp(-60, 167, u), lerp(8, 0, u), 1);
  mostra($('c7-solte'), t < T.arq[0]);
  T.linhas7.forEach((a, k) => {
    const q = eo(pr(t, a, a + 0.3));
    const el = $('c7-r' + k); op(el, q); tf(el, 0, (1 - q) * 16);
  });
  const pulso = Math.max(0, 1 - Math.abs(t - T.clique7) / 0.14);
  tf($('c7-botao'), 240, 541, 0, 1 - 0.05 * pulso, 240, 541);
  const ok = pr(t, T.importados, T.importados + 0.25);
  op($('c7-ok'), ok);
  tf($('c7-ok-c'), 240, 230, 0, Math.max(0.01, eb(pr(t, T.importados + 0.05, T.importados + 0.5))));
}

/** cena 8: cancelar é um clique e o ZIP com tudo sai voando para a mão da Ana */
function cenaOito(t) {
  const c = $('card8');
  const ent = eo(pr(t, T.card8, T.card8 + 0.5));
  const sai = pr(t, T.c11[1] - 0.3, T.c11[1] + 0.2);
  op(c, ent * (1 - sai));
  const z = $('zip8');
  const voo = pr(t, T.zip8[0], T.zip8[1]);
  mostra(z, t >= T.zip8[0] && t < T.pega8 + 0.35);
  if (ent > 0 && sai < 1) {
    tf(c, 530 + (1 - ent) * 90, 600);
    const pulso = Math.max(0, 1 - Math.abs(t - T.clique8) / 0.14);
    tf($('c8-botao'), 240, 541, 0, 1 - 0.05 * pulso, 240, 541);
    const ok = pr(t, T.cancelada, T.cancelada + 0.25);
    op($('c8-ok'), ok);
    tf($('c8-ok-c'), 240, 220, 0, Math.max(0.01, eb(pr(t, T.cancelada + 0.05, T.cancelada + 0.5))));
  }
  if (t >= T.zip8[0] && t < T.pega8 + 0.35) {
    const p0 = [770, 960], p1 = [560, 760], p2 = [300, 1090];
    const [x, y] = bez(p0, p1, p2, eio(voo));
    const sumir = pr(t, T.pega8, T.pega8 + 0.35);
    tf(z, x, y, lerp(-8, 6, voo), lerp(0.55, 0.62, voo) * (1 - 0.4 * sumir));
    z.style.opacity = 1 - sumir;
  }
  for (let k = 0; k < 8; k++) {
    const f = $('fb' + k), u = pr(t, T.pega8, T.pega8 + 0.8);
    mostra(f, u > 0 && u < 1);
    if (u > 0 && u < 1) {
      const ang = (k / 8) * Math.PI * 2 + 0.3, d = eo(u) * 150;
      f.setAttribute('cx', 300 + Math.cos(ang) * d); f.setAttribute('cy', 1090 + Math.sin(ang) * d); f.setAttribute('r', 10 * (1 - u)); f.setAttribute('opacity', 1 - u);
    }
  }
}

function quadro(t) {
  legenda(t);
  op($('painel'), 1 - pr(t, T.c11[1] - 0.3, T.c11[1] + 0.3));
  // elementos que só vivem em certas cenas começam ocultos e cada função liga o que precisa
  cenaEscritorio(t);
  cenaSalao(t);
  cenaSeis(t);
  cenaModelos(t);
  cenaCriar(t);
  cenaEquipe(t);
  cenaSete(t);
  cenaOito(t);
  cenaFecho(t);
}
window.quadro = quadro;
