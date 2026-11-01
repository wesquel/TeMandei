/** Tipos que o servidor deixa visualizar sem baixar (PDF e imagens já inspecionados). Mantenha igual ao backend. */
const VISUALIZAVEIS = new Set(['application/pdf', 'image/jpeg', 'image/png']);

export function podeVisualizar(tipo: string): boolean {
  return VISUALIZAVEIS.has(tipo);
}

/**
 * Nome curto para listas: nomes de câmera e de WhatsApp passam de 40 caracteres e viram um bloco ilegível. Mantém o começo e o
 * fim do nome (onde costuma estar o que identifica) e a extensão: "WhatsApp Image 2026-10-17 at 14.32.11.jpeg" vira
 * "WhatsApp Image 2026-…14.32.11.jpeg". O nome inteiro continua no `title` e no visualizador.
 */
export function nomeCurto(nome: string, max = 34): string {
  if (nome.length <= max) return nome;
  const dot = nome.lastIndexOf('.');
  const extensao = dot > 0 && nome.length - dot <= 6 ? nome.slice(dot) : '';
  const base = extensao ? nome.slice(0, dot) : nome;
  const espaco = Math.max(8, max - extensao.length - 1);
  const inicio = Math.ceil(espaco * 0.6);
  const fim = espaco - inicio;
  return `${base.slice(0, inicio).trimEnd()}…${fim > 0 ? base.slice(-fim).trimStart() : ''}${extensao}`;
}

const ROTULOS: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/heic': 'HEIC',
  'text/csv': 'CSV',
  'application/xml': 'XML',
  'text/xml': 'XML',
  'application/x-ofx': 'OFX',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
};

/** Etiqueta curta do tipo ("PDF", "JPG", "XLSX"…): o que o contador reconhece de relance. */
export function rotuloTipo(arquivo: { nome: string; tipo: string }): string {
  const conhecido = ROTULOS[arquivo.tipo];
  if (conhecido) return conhecido;
  const dot = arquivo.nome.lastIndexOf('.');
  const extensao = dot > 0 ? arquivo.nome.slice(dot + 1).toUpperCase() : '';
  return extensao && extensao.length <= 5 ? extensao : 'ARQ';
}

export type CategoriaArquivo = 'pdf' | 'imagem' | 'planilha' | 'dados' | 'outro';

const EXTENSOES: Record<string, CategoriaArquivo> = {
  pdf: 'pdf',
  jpg: 'imagem', jpeg: 'imagem', png: 'imagem', heic: 'imagem', heif: 'imagem', webp: 'imagem',
  xlsx: 'planilha', xls: 'planilha', csv: 'planilha', ods: 'planilha',
  xml: 'dados', ofx: 'dados',
};

/**
 * A família do arquivo, para dar cor à etiqueta de tipo: PDF vermelho, imagem azul, planilha verde, XML/OFX âmbar e o resto na cor
 * padrão. Vale o tipo declarado e, na falta dele, a extensão; a cor sempre vem junto do texto ("PDF", "JPG"), nunca sozinha.
 */
export function categoriaArquivo(arquivo: { nome: string; tipo: string }): CategoriaArquivo {
  if (arquivo.tipo === 'application/pdf') return 'pdf';
  if (arquivo.tipo.startsWith('image/')) return 'imagem';
  if (arquivo.tipo === 'text/csv' || arquivo.tipo.includes('spreadsheetml') || arquivo.tipo === 'application/vnd.ms-excel') return 'planilha';
  if (arquivo.tipo.includes('xml') || arquivo.tipo === 'application/x-ofx') return 'dados';
  const dot = arquivo.nome.lastIndexOf('.');
  return (dot > 0 && EXTENSOES[arquivo.nome.slice(dot + 1).toLowerCase()]) || 'outro';
}

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
