/*
 * Linha do tempo única do teaser animado (em segundos): a página (pagina.js) lê estes instantes para animar e o montador
 * (montar.mjs) lê os mesmos para pôr os sons e a voz nos mesmos pontos. Mexeu aqui, mexeu nos dois.
 */
export const T = {
  total: 36.2,
  c1: [0, 5], c2: [5, 11], c3: [11, 16], c4: [16, 19.5], c5: [19.5, 23.2], c6: [23.2, 27.6], c7: [27.6, 36.2],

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
  // cena 7 — fecho
  fecho: [27.6, 28.2, 28.9, 30.0], aceno: 29.0,
  entrada: 5.6, saida: 34.8,
};

/**
 * Frases da narração (arquivo cartesia ... Heitor ... speed-1.2, 29,04 s) cortadas nas pausas, e o instante do vídeo em que cada uma COMEÇA A FALAR.
 * de/ate = recorte no arquivo (s); fala = quando a voz começa no vídeo (o recorte começa uns 0,12 s antes da fala).
 */
export const VOZ = [
  { de: 0.0, ate: 0.92, fala: 0.45, txt: 'Fim de mês.' },
  { de: 1.14, ate: 4.57, fala: 1.35, txt: 'E você, de novo, correndo atrás de documento no WhatsApp.' },
  { de: 4.90, ate: 7.49, fala: 5.5, txt: 'Com o TeMandei, você pede tudo por um link.' },
  { de: 7.51, ate: 8.97, fala: 11.2, txt: 'O cliente abre no celular.' },
  { de: 9.07, ate: 10.84, fala: 13.9, txt: 'Sem senha, sem cadastro.' },
  { de: 11.04, ate: 13.90, fala: 16.3, txt: 'Vai enviando cada documento e vendo o que já mandou.' },
  { de: 14.11, ate: 17.16, fala: 20.0, txt: 'E, se esquecer, recebe um lembrete por e-mail.' },
  { de: 17.39, ate: 21.32, fala: 23.4, txt: 'Você acompanha, aceita e baixa tudo organizado em um ZIP.' },
  { de: 21.53, ate: 22.23, fala: 27.6, txt: 'TeMandei.' },
  { de: 22.47, ate: 25.96, fala: 28.2, txt: 'Trinta dias grátis, com cinco vagas de escritório fundador.' },
  { de: 26.19, ate: 29.04, fala: 31.9, txt: 'Em temandei ponto com ponto br.' },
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
  return e.sort((a, b) => a.t - b.t);
}
