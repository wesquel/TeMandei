// Arte original: mão direita segurando o celular (camadas: fundo = antebraço + palma + dedos + corpo; frente = polegar + brilho)
// Anatomia: a palma fica ATRÁS do aparelho, o antebraço sai por baixo, os quatro dedos dão a volta pela borda direita e o polegar
// descansa na borda esquerda (curto, saindo da palma, com a ponta só na moldura: nunca cobre a tela).
// Geometria da tela (em px do quadro 1920x1080) exportada em TELA.
export const TELA = { x: 798, y: 168, w: 360, h: 779, r: 46 };
const P = { x: TELA.x - 16, y: TELA.y - 16, w: TELA.w + 32, h: TELA.h + 32, r: 62 };
const pele = `
  <linearGradient id="pele" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#F2C3A5"/><stop offset=".55" stop-color="#E5A888"/><stop offset="1" stop-color="#CF8A6C"/>
  </linearGradient>
  <linearGradient id="dedoG" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#D9977A"/><stop offset=".35" stop-color="#EDB99D"/><stop offset="1" stop-color="#E3A383"/>
  </linearGradient>
  <linearGradient id="bracoG" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#D89A7E"/><stop offset=".45" stop-color="#EDBB9F"/><stop offset="1" stop-color="#DFA182"/>
  </linearGradient>
  <linearGradient id="polegarG" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#E3A383"/><stop offset=".45" stop-color="#F0C2A7"/><stop offset="1" stop-color="#E1A183"/>
  </linearGradient>
  <linearGradient id="unha" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#F9E1D5"/><stop offset="1" stop-color="#EFC3B0"/>
  </linearGradient>
  <filter id="sombra" x="-30%" y="-30%" width="160%" height="160%">
    <feDropShadow dx="0" dy="28" stdDeviation="34" flood-color="#1B2250" flood-opacity=".22"/>
  </filter>
  <filter id="sombraDedo" x="-50%" y="-50%" width="200%" height="200%">
    <feDropShadow dx="-3" dy="5" stdDeviation="5" flood-color="#5A2E1E" flood-opacity=".30"/>
  </filter>
  <filter id="sombraSuave" x="-50%" y="-50%" width="200%" height="200%">
    <feDropShadow dx="2" dy="4" stdDeviation="4" flood-color="#5A2E1E" flood-opacity=".26"/>
  </filter>`;

export function fundo() {
  const R = P.x + P.w; // borda direita do aparelho (1174)
  // dedos: cápsulas que saem de trás da borda direita; indicador mais comprido, mínimo mais curto e fino.
  const dedo = (y, h, sai) => {
    const w = 46 + sai;
    return `<g filter="url(#sombraSuave)">
      <rect x="${R - 46}" y="${y}" width="${w}" height="${h}" rx="${h * 0.47}" fill="url(#dedoG)"/>
      <rect x="${R - 10}" y="${y + 7}" width="${sai - 4}" height="${h * 0.16}" rx="${h * 0.08}" fill="#fff" opacity=".22"/>
      <path d="M ${R + sai * 0.32} ${y + h * 0.2} C ${R + sai * 0.4} ${y + h * 0.4} ${R + sai * 0.4} ${y + h * 0.6} ${R + sai * 0.32} ${y + h * 0.8}" fill="none" stroke="#B5694F" stroke-width="2.6" stroke-linecap="round" opacity=".42"/>
    </g>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <defs>${pele}</defs>
  <g filter="url(#sombra)">
    <!-- antebraço + palma (atrás do aparelho): estreita para baixo, como um punho natural -->
    <path d="M 826 1100 C 810 1050 768 1005 750 930 C 744 896 770 862 830 850 L 1100 810 C 1170 838 1212 915 1208 985 C 1206 1040 1214 1072 1224 1100 Z" fill="url(#bracoG)"/>
    <path d="M 1208 985 C 1206 1040 1214 1072 1224 1100 L 1160 1100 C 1160 1050 1166 1010 1160 960 Z" fill="#B9745A" opacity=".16"/>
    ${dedo(548, 92, 54)}${dedo(646, 96, 62)}${dedo(748, 92, 56)}${dedo(846, 76, 42)}
    <rect x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" rx="${P.r}" fill="#14161F"/>
    <rect x="${P.x + 3}" y="${P.y + 3}" width="${P.w - 6}" height="${P.h - 6}" rx="${P.r - 3}" fill="none" stroke="#3A3F52" stroke-width="2"/>
    <rect x="${P.x + P.w - 1}" y="${P.y + 170}" width="6" height="90" rx="3" fill="#2A2E3C"/>
    <rect x="${P.x - 5}" y="${P.y + 150}" width="6" height="56" rx="3" fill="#2A2E3C"/>
    <rect x="${P.x - 5}" y="${P.y + 222}" width="6" height="56" rx="3" fill="#2A2E3C"/>
  </g>
  <rect x="${TELA.x}" y="${TELA.y}" width="${TELA.w}" height="${TELA.h}" rx="${TELA.r}" fill="#FFFFFF"/>
</svg>`;
}

export function frente() {
  // ilha dinâmica, reflexo do vidro e polegar: curto e grosso, nasce na palma (base atrás do polegar) e apoia só na moldura esquerda
  const ix = TELA.x + TELA.w / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <defs>${pele}
    <linearGradient id="vidro" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".14"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="clipTela"><rect x="${TELA.x}" y="${TELA.y}" width="${TELA.w}" height="${TELA.h}" rx="${TELA.r}"/></clipPath>
  </defs>
  <rect x="${ix - 58}" y="${TELA.y + 12}" width="116" height="34" rx="17" fill="#0B0C11"/>
  <rect x="${TELA.x}" y="${TELA.y}" width="${TELA.w}" height="${TELA.h}" fill="url(#vidro)" clip-path="url(#clipTela)"/>
  <g filter="url(#sombraDedo)">
    <!-- polegar: ponta arredondada na moldura (x ≤ 796, antes da tela), articulação, base que se funde à palma -->
    <path d="M 750 728 C 780 728 792 760 790 804 C 788 862 786 920 790 996 C 796 1034 814 1064 840 1100 L 826 1100 C 770 1060 712 985 704 902 C 700 842 706 790 712 770 C 718 745 730 728 750 728 Z" fill="url(#polegarG)"/>
  </g>
  <!-- detalhes do polegar: unha de lado, brilho, dobras da articulação -->
  <ellipse cx="737" cy="772" rx="19" ry="30" transform="rotate(-7 737 772)" fill="url(#unha)" opacity=".92"/>
  <path d="M 724 748 C 732 740 744 738 752 740" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".35"/>
  <path d="M 722 800 C 721 840 719 880 722 920" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity=".22"/>
  <path d="M 706 880 C 730 892 760 892 788 880" fill="none" stroke="#B5694F" stroke-width="3" stroke-linecap="round" opacity=".38"/>
  <path d="M 708 902 C 732 912 760 912 788 902" fill="none" stroke="#B5694F" stroke-width="2.4" stroke-linecap="round" opacity=".26"/>
</svg>`;
}
