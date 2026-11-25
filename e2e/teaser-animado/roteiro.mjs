/*
 * Linha do tempo única do teaser animado (em segundos): a página (pagina.js) lê estes instantes para animar e o montador
 * (montar.mjs) lê os mesmos para pôr os sons e a voz nos mesmos pontos. Mexeu aqui, mexeu nos dois.
 */
export const T = {
  total: 56.3,
  c1: [0, 5], c2: [5, 11], c3: [11, 16], c4: [16, 19.5], c5: [19.5, 23.2], c6: [23.2, 27.4],
  c7: [27.4, 31.0], c8: [31.0, 36.1], c9: [36.1, 39.0], c10: [39.0, 42.6], c11: [42.6, 48.0], c12: [48.0, 56.3],

  // cena 1 — mensagens chegando no celular da Ana
  pop: [0.9, 1.7, 2.5, 3.3],
  // cena 2 — a Ana cria a solicitação
  desloca1: 5.0, anaNormal: 5.9, card2: 5.6, digita: 6.2, modelo: 7.8, itens: [8.2, 8.4, 8.6], clique: 9.2, criada: 9.4, saiLink: [10.3, 10.95],
  // cena 3 — a Marta recebe e abre o link
  aviao: [11.1, 12.3], vibra: 12.3, banner: 12.4, toque: 13.4, boas: 13.6, fala: [14.1, 15.8], semSenha: [13.9, 16.2], martaFeliz: 14.6,
  // cena 4 — ela vai enviando
  desloca2: 15.8, card45: 16.3, envio: 16.4, docs: [[17.2, 18.0], [18.7, 19.5], [21.9, 22.6]],
  // cena 5 — esquece e recebe o lembrete
  diaSeguinte: [19.7, 23.2], esqueci: [19.9, 21.2], lembrete: [21.2, 23.0], martaFeliz2: 22.7,
  // cena 6 — a Ana recebe tudo
  card6: 23.5, lid: 23.9, aceitar: 25.0, aceitos: [25.3, 25.6, 25.9], anaFeliz: 26.0, zipBotao: 26.3, zip: 26.5, anaBraco: 26.6,
  // cena 7 — os modelos já vêm prontos, um clique para usar
  cardM: 27.55, modelosLinhas: [27.9, 28.05, 28.2, 28.35], cliqueM: 29.3, copiaM: 29.45,
  // cena 8 — criar o seu modelo: itens da biblioteca e itens digitados
  cardC: 31.15, itensC: [32.9, 33.4, 33.9], digitaC: [34.4, 35.05], itemDigitado: 35.1, cliqueC: 35.4, criadoC: 35.55,
  // cena 9 — convidar a equipe pelo e-mail
  cardE: 36.2, digitaE: [36.5, 37.4], papelE: 37.6, cliqueE: 38.2, conviteE: 38.35,
  // cena 10 — trazer os clientes é só importar a planilha
  card7: 39.2, arq: [39.9, 40.55], linhas7: [40.95, 41.2, 41.45], clique7: 41.9, importados: 42.05,
  // cena 11 — sair também é fácil: cancelar e levar os arquivos
  card8: 42.9, clique8: 45.3, cancelada: 45.45, zip8: [46.1, 47.2], pega8: 47.2,
  // cena 12 — fecho
  fecho: [48.0, 48.9, 50.0, 52.1], aceno: 49.5,
  entrada: 5.6, saida: 54.9,
};

/**
 * Frases da narração (arquivo cartesia_2026-11-23T04_09_11Z_Heitor_sonic-3.6-2026-08-27.wav, 48,32 s) cortadas nas pausas, e o instante do vídeo
 * em que cada uma COMEÇA A FALAR. de/ate = recorte no arquivo (s); fala = quando a voz começa no vídeo (o recorte começa ~0,12 s antes da fala).
 */
export const VOZ = [
  { de: 0.0, ate: 1.03, fala: 0.45, txt: 'Fim de mês.' },
  { de: 1.09, ate: 4.70, fala: 1.35, txt: 'E você, de novo, correndo atrás de documento no WhatsApp.' },
  { de: 4.86, ate: 7.56, fala: 5.5, txt: 'Com o TeMandei, você pede tudo por um link.' },
  { de: 7.64, ate: 9.22, fala: 11.2, txt: 'O cliente abre no celular.' },
  { de: 9.29, ate: 11.92, fala: 13.9, txt: 'Tudo por um link seguro, sem criar conta.' },
  { de: 12.03, ate: 15.07, fala: 16.4, txt: 'Vai enviando cada documento e vendo o que já mandou.' },
  { de: 15.19, ate: 18.80, fala: 20.0, txt: 'E, se esquecer, recebe um lembrete por e-mail.' },
  { de: 18.90, ate: 23.00, fala: 23.4, txt: 'Você acompanha, aceita e baixa tudo organizado em um ZIP.' },
  { de: 23.10, ate: 26.12, fala: 27.7, txt: 'Os modelos já vêm prontos, e é só um clique para usar.' },
  { de: 26.19, ate: 30.65, fala: 31.1, txt: 'Criar os seus também é fácil: escolha itens da biblioteca ou digite os seus.' },
  { de: 30.65, ate: 33.18, fala: 36.3, txt: 'E a equipe? É só convidar pelo e-mail.' },
  { de: 33.29, ate: 36.60, fala: 39.2, txt: 'Trazer os seus clientes é bem simples: é só importar a planilha.' },
  { de: 36.71, ate: 41.69, fala: 42.7, txt: 'E se não for para você, sair também é fácil: é só cancelar e levar os seus arquivos.' },
  { de: 41.77, ate: 42.59, fala: 48.3, txt: 'TeMandei.' },
  { de: 42.68, ate: 45.98, fala: 48.9, txt: 'Teste grátis por quatorze dias, sem cartão de crédito.' },
  { de: 46.03, ate: 48.32, fala: 52.4, txt: 'Em temandei ponto com ponto br.' },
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
  // modelos prontos, criar o seu e convidar a equipe
  e.push(...T.modelosLinhas.map((x) => ({ t: x, tipo: 'tecla' })), { t: T.cliqueM, tipo: 'toque' }, { t: T.copiaM, tipo: 'plim' });
  e.push(...T.itensC.map((x) => ({ t: x, tipo: 'tecla' })));
  for (let i = 0; i < 10; i++) e.push({ t: T.digitaC[0] + (i * (T.digitaC[1] - T.digitaC[0])) / 10, tipo: i === 8 ? 'espaco' : 'tecla' });
  e.push({ t: T.cliqueC, tipo: 'toque' }, { t: T.criadoC, tipo: 'plim' });
  for (let i = 0; i < 12; i++) e.push({ t: T.digitaE[0] + (i * (T.digitaE[1] - T.digitaE[0])) / 12, tipo: 'tecla' });
  e.push({ t: T.papelE, tipo: 'toque' }, { t: T.cliqueE, tipo: 'toque' }, { t: T.conviteE, tipo: 'plim' });
  // importar a planilha
  e.push({ t: T.arq[0], tipo: 'whoosh' }, ...T.linhas7.map((t) => ({ t, tipo: 'tecla' })), { t: T.clique7, tipo: 'toque' }, { t: T.importados, tipo: 'plim' });
  // cancelar e levar os arquivos
  e.push({ t: T.clique8, tipo: 'toque' }, { t: T.cancelada, tipo: 'plim' }, { t: T.zip8[0], tipo: 'whoosh' }, { t: T.pega8, tipo: 'plim' });
  return e.sort((a, b) => a.t - b.t);
}
