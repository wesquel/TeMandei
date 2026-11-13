/*
 * Linha do tempo única do teaser animado (em segundos): a página (pagina.js) lê estes instantes para animar e o montador
 * (montar.mjs) lê os mesmos para pôr os sons e a voz nos mesmos pontos. Mexeu aqui, mexeu nos dois.
 */
export const T = {
  total: 45.0,
  c1: [0, 5], c2: [5, 11], c3: [11, 16], c4: [16, 19.5], c5: [19.5, 23.2], c6: [23.2, 27.4], c7: [27.4, 31.0], c8: [31.0, 36.6], c9: [36.6, 45.0],

  // cena 1 — mensagens chegando no celular da Ana
  pop: [0.9, 1.7, 2.5, 3.3],
  // cena 2 — a Ana cria a solicitação
  desloca1: 5.0, anaNormal: 5.9, card2: 5.6, digita: 6.2, modelo: 7.8, itens: [8.2, 8.4, 8.6], clique: 9.2, criada: 9.4, saiLink: [10.3, 10.95],
  // cena 3 — a Marta recebe e abre o link
  aviao: [11.1, 12.3], vibra: 12.3, banner: 12.4, toque: 13.4, boas: 13.6, fala: [14.1, 15.8], semSenha: [13.9, 15.9], martaFeliz: 14.6,
  // cena 4 — ela vai enviando
  desloca2: 15.8, card45: 16.3, envio: 16.4, docs: [[17.2, 18.0], [18.7, 19.5], [21.9, 22.6]],
  // cena 5 — esquece e recebe o lembrete
  diaSeguinte: [19.7, 23.2], esqueci: [19.9, 21.2], lembrete: [21.2, 23.0], martaFeliz2: 22.7,
  // cena 6 — a Ana recebe tudo
  card6: 23.5, lid: 23.9, aceitar: 25.0, aceitos: [25.3, 25.6, 25.9], anaFeliz: 26.0, zipBotao: 26.3, zip: 26.5, anaBraco: 26.6,
  // cena 7 — trazer os clientes é só importar a planilha
  card7: 27.6, arq: [28.3, 28.95], linhas7: [29.35, 29.6, 29.85], clique7: 30.3, importados: 30.45,
  // cena 8 — sair também é fácil: cancelar e levar os arquivos
  card8: 31.3, clique8: 34.0, cancelada: 34.15, zip8: [34.8, 35.9], pega8: 35.9,
  // cena 9 — fecho
  fecho: [36.6, 37.5, 38.6, 40.7], aceno: 38.0,
  entrada: 5.6, saida: 43.6,
};

/**
 * Frases da narração (arquivo cartesia_2026-11-13T13_10_34Z_Heitor_..._speed-1.2.wav, 36,56 s) cortadas nas pausas, e o instante do vídeo
 * em que cada uma COMEÇA A FALAR. de/ate = recorte no arquivo (s); fala = quando a voz começa no vídeo (o recorte começa ~0,12 s antes da fala).
 */
export const VOZ = [
  { de: 0.0, ate: 0.95, fala: 0.45, txt: 'Fim de mês.' },
  { de: 0.98, ate: 4.55, fala: 1.35, txt: 'E você, de novo, correndo atrás de documento no WhatsApp.' },
  { de: 4.67, ate: 7.31, fala: 5.5, txt: 'Com o TeMandei, você pede tudo por um link.' },
  { de: 7.36, ate: 8.85, fala: 11.2, txt: 'O cliente abre no celular.' },
  { de: 8.90, ate: 10.79, fala: 13.9, txt: 'Sem senha, sem cadastro.' },
  { de: 10.85, ate: 13.68, fala: 16.3, txt: 'Vai enviando cada documento e vendo o que já mandou.' },
  { de: 13.77, ate: 16.96, fala: 20.0, txt: 'E, se esquecer, recebe um lembrete por e-mail.' },
  { de: 17.07, ate: 20.99, fala: 23.4, txt: 'Você acompanha, aceita e baixa tudo organizado em um ZIP.' },
  { de: 21.10, ate: 24.50, fala: 27.7, txt: 'Trazer os seus clientes é bem simples: é só importar a planilha.' },
  { de: 24.54, ate: 29.71, fala: 31.3, txt: 'E se não for para você, sair também é fácil: é só cancelar e levar os seus arquivos.' },
  { de: 29.78, ate: 30.59, fala: 36.9, txt: 'TeMandei.' },
  { de: 30.71, ate: 34.10, fala: 37.5, txt: 'Teste grátis por quatorze dias, sem cartão de crédito.' },
  { de: 34.13, ate: 36.56, fala: 41.0, txt: 'Em temandei ponto com ponto br.' },
];

/** Sons de interface nos instantes da animação. tipo: toque|tecla|espaco (do sons-video.mjs) ou plim|whoosh|buzz (sintetizados no montar.mjs) */
export function eventos() {
  const e = [];
  T.pop.forEach((t) => { e.push({ t, tipo: 'buzz' }, { t: t + 0.02, tipo: 'toque' }); });
  const nTec = 24;
  for (let i = 0; i < nTec; i += 2) e.push({ t: T.digita + i / 18, tipo: i === 8 || i === 14 ? 'espaco' : 'tecla' });
  e.push({ t: T.modelo, tipo: 'toque' });
  T.itens.forEach((t) => e.push({ t, tipo: 'tecla' }));
  e.push({ t: T.clique, tipo: 'toque' }, { t: T.criada + 0.05, tipo: 'plim' }, { t: T.saiLink[0], tipo: 'whoosh' });
  e.push({ t: T.aviao[0], tipo: 'whoosh' }, { t: T.vibra, tipo: 'buzz' }, { t: T.vibra + 0.3, tipo: 'buzz' }, { t: T.toque, tipo: 'toque' });
  e.push({ t: T.semSenha[0], tipo: 'plim' });
  for (const [a, b] of T.docs) { e.push({ t: a, tipo: 'whoosh' }, { t: b, tipo: 'plim' }); }
  e.push({ t: T.lembrete[0] + 0.1, tipo: 'plim' });
  e.push({ t: T.aceitar, tipo: 'toque' }, ...T.aceitos.map((t) => ({ t, tipo: 'plim' })));
  e.push({ t: T.zipBotao, tipo: 'toque' }, { t: T.zip, tipo: 'plim' });
  // importar a planilha
  e.push({ t: T.arq[0], tipo: 'whoosh' }, ...T.linhas7.map((t) => ({ t, tipo: 'tecla' })), { t: T.clique7, tipo: 'toque' }, { t: T.importados, tipo: 'plim' });
  // cancelar e levar os arquivos
  e.push({ t: T.clique8, tipo: 'toque' }, { t: T.cancelada, tipo: 'plim' }, { t: T.zip8[0], tipo: 'whoosh' }, { t: T.pega8, tipo: 'plim' });
  return e.sort((a, b) => a.t - b.t);
}
