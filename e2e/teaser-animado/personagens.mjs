/*
 * Personagens do teaser animado, desenhados em SVG (vetor plano, cores do TeMandei). Cada personagem cabe numa caixa 400x520 com a cabeça
 * centrada em (200,160). Grupos com id ("olhos", "boca", "braco-d"...) existem para a animação mexer depois.
 *
 *   ana(expr)    contadora: blusa azul da marca, coque. expr: 'cansada' | 'normal' | 'feliz'
 *   marta(expr)  cliente, dona de salão: cabelo cacheado, top lilás, avental. expr: 'normal' | 'esqueci' | 'feliz'
 */
export const COR = {
  fundo: '#F4F5FA', texto: '#1F2133', primaria: '#0013B7', suave: '#E6E8FB', suave2: '#CDD2F8', muted: '#565A74',
  traco: '#2A2233', rubor: '#FF8F7E', suor: '#8FB4FF', papel: '#FFFFFF', ok: '#1F9D63',
};

const rostoPor = (expr, pele, sombra) => {
  const t = COR.traco;
  const olhosPontos = `<ellipse cx="172" cy="162" rx="8" ry="10.5" fill="${t}"/><ellipse cx="228" cy="162" rx="8" ry="10.5" fill="${t}"/>
    <circle cx="175" cy="158" r="3" fill="#fff"/><circle cx="231" cy="158" r="3" fill="#fff"/>`;
  const rubor = `<circle cx="146" cy="192" r="13" fill="${COR.rubor}" opacity=".32"/><circle cx="254" cy="192" r="13" fill="${COR.rubor}" opacity=".32"/>`;
  const sobr = (d1, d2) => `<path d="${d1}" stroke="${t}" stroke-width="5" stroke-linecap="round" fill="none"/><path d="${d2}" stroke="${t}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
  switch (expr) {
    case 'cansada':
      return `<g id="olhos">
          <ellipse cx="172" cy="164" rx="8" ry="9" fill="${t}"/><ellipse cx="228" cy="164" rx="8" ry="9" fill="${t}"/>
          <rect x="161" y="150" width="22" height="13" rx="5" fill="${pele}"/><rect x="217" y="150" width="22" height="13" rx="5" fill="${pele}"/>
          <path d="M160 163 Q172 168 184 163" stroke="${t}" stroke-width="3.5" stroke-linecap="round" fill="none"/>
          <path d="M216 163 Q228 168 240 163" stroke="${t}" stroke-width="3.5" stroke-linecap="round" fill="none"/>
          <path d="M160 178 Q172 184 184 178" stroke="${sombra}" stroke-width="4" stroke-linecap="round" fill="none"/>
          <path d="M216 178 Q228 184 240 178" stroke="${sombra}" stroke-width="4" stroke-linecap="round" fill="none"/>
        </g>
        ${sobr('M154 146 Q168 134 190 141', 'M210 141 Q232 134 246 146')}
        <path id="boca" d="M182 208 Q191 200 200 208 T218 208" stroke="${t}" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        <path d="M272 112 q11 19 0 28 q-11 -9 0 -28z" fill="${COR.suor}"/>${rubor}`;
    case 'feliz':
      return `<g id="olhos"><path d="M160 166 Q172 148 184 166" stroke="${t}" stroke-width="5" stroke-linecap="round" fill="none"/>
          <path d="M216 166 Q228 148 240 166" stroke="${t}" stroke-width="5" stroke-linecap="round" fill="none"/></g>
        ${sobr('M156 138 Q172 128 188 138', 'M212 138 Q228 128 244 138')}
        <path id="boca" d="M170 192 Q200 232 230 192 Q200 200 170 192Z" fill="#fff" stroke="${t}" stroke-width="4" stroke-linejoin="round"/>${rubor}`;
    case 'esqueci':
      return `<g id="olhos"><ellipse cx="172" cy="162" rx="8" ry="10.5" fill="${t}"/><ellipse cx="228" cy="162" rx="8" ry="10.5" fill="${t}"/>
          <circle cx="170" cy="158" r="3" fill="#fff"/><circle cx="226" cy="158" r="3" fill="#fff"/></g>
        ${sobr('M156 134 Q172 124 188 136', 'M212 136 Q228 124 244 134')}
        <path id="boca" d="M176 204 Q196 218 224 198" stroke="${t}" stroke-width="4.5" stroke-linecap="round" fill="none"/>
        <path d="M270 114 q11 19 0 28 q-11 -9 0 -28z" fill="${COR.suor}"/>${rubor}`;
    default: // normal
      return `<g id="olhos">${olhosPontos}</g>${sobr('M158 140 Q172 132 188 138', 'M212 138 Q228 132 242 140')}
        <path id="boca" d="M178 198 Q200 214 222 198" stroke="${t}" stroke-width="4.5" stroke-linecap="round" fill="none"/>${rubor}`;
  }
};

/** Contadora. Cabelo escuro liso preso em coque, blusa azul da marca com gola branca, pele clara-morena. */
export const ana = (expr = 'normal') => {
  const pele = '#E9B48C', sombra = '#C58C68', cabelo = '#2B2340';
  return `<g class="ana">
    <g id="corpo"><path d="M82 340 Q82 266 146 254 L254 254 Q318 266 318 340 L318 530 L82 530 Z" fill="${COR.primaria}"/>
      <path d="M170 254 L200 300 L230 254 Z" fill="#fff"/><path d="M200 300 L200 530" stroke="#000" stroke-opacity=".12" stroke-width="3"/></g>
    <rect x="178" y="214" width="44" height="50" rx="14" fill="${sombra}"/>
    <circle id="coque" cx="200" cy="58" r="30" fill="${cabelo}"/>
    <path d="M124 160 Q120 72 200 70 Q280 72 276 160 L278 224 Q240 206 200 206 Q160 206 122 224 Z" fill="${cabelo}"/>
    <circle cx="131" cy="170" r="13" fill="${pele}"/><circle cx="269" cy="170" r="13" fill="${pele}"/>
    <ellipse cx="200" cy="162" rx="68" ry="76" fill="${pele}"/>
    <path d="M130 156 Q138 94 206 92 Q264 96 272 156 Q236 120 176 120 Q150 124 130 156Z" fill="${cabelo}"/>
    <rect x="186" y="46" width="28" height="9" rx="4.5" fill="${COR.primaria}"/>
    ${rostoPor(expr, pele, sombra)}
  </g>`;
};

/** Cliente (dona de salão). Cabelo cacheado volumoso, top lilás com avental branco e uma presilha azul. */
export const marta = (expr = 'normal') => {
  const pele = '#B97B5C', sombra = '#98624A', cabelo = '#3A2420';
  const cachos = [[120, 110, 40], [150, 78, 42], [200, 64, 44], [250, 78, 42], [282, 110, 40], [108, 160, 36], [292, 160, 36], [124, 205, 30], [276, 205, 30]]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
  return `<g class="marta">
    <g id="corpo"><path d="M84 340 Q84 266 148 254 L252 254 Q316 266 316 340 L316 640 L84 640 Z" fill="#B7BEF3"/>
      <path d="M130 330 L270 330 L282 640 L118 640 Z" fill="#fff"/>
      <path d="M150 262 L162 330 M250 262 L238 330" stroke="#fff" stroke-width="12" stroke-linecap="round"/>
      <rect x="170" y="372" width="60" height="42" rx="9" fill="${COR.suave}" stroke="${COR.suave2}" stroke-width="3"/></g>
    <rect x="178" y="214" width="44" height="50" rx="14" fill="${sombra}"/>
    <g id="cabelo-fundo" fill="${cabelo}">${cachos}</g>
    <circle cx="132" cy="172" r="13" fill="${pele}"/><circle cx="268" cy="172" r="13" fill="${pele}"/>
    <circle cx="132" cy="192" r="6.5" fill="${COR.primaria}"/><circle cx="268" cy="192" r="6.5" fill="${COR.primaria}"/>
    <ellipse cx="200" cy="164" rx="66" ry="74" fill="${pele}"/>
    <path d="M132 150 Q142 92 200 90 Q258 92 268 150 Q232 118 200 124 Q164 118 132 150Z" fill="${cabelo}"/>
    <circle cx="150" cy="104" r="26" fill="${cabelo}"/><circle cx="250" cy="104" r="26" fill="${cabelo}"/>
    <rect x="236" y="96" width="34" height="10" rx="5" fill="${COR.primaria}" transform="rotate(-18 253 101)"/>
    ${rostoPor(expr, pele, sombra)}
  </g>`;
};

/** Mão (círculo) e braço (retângulo arredondado) simples para as cenas. */
export const braco = (x1, y1, x2, y2, cor, pele, larg = 46) => {
  const dx = x2 - x1, dy = y2 - y1, comp = Math.hypot(dx, dy), ang = Math.atan2(dy, dx) * 180 / Math.PI;
  return `<g><rect x="${x1}" y="${y1 - larg / 2}" width="${comp}" height="${larg}" rx="${larg / 2}" fill="${cor}" transform="rotate(${ang} ${x1} ${y1})"/>
    <circle cx="${x2}" cy="${y2}" r="${larg * 0.62}" fill="${pele}"/></g>`;
};
