const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const plain = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Quanto tempo o escritório guarda o que a pessoa enviar (e quando apaga), dito com todas as letras. */
export function retentionNote(view: { arquivosApagados: boolean; apagarEm: string | null; retencaoDias: number }): string {
  if (view.arquivosApagados) return 'Os arquivos deste pedido já foram apagados pelo prazo de retenção do escritório.';
  if (view.apagarEm) return `Os arquivos que você enviar ficam guardados até ${formatDate(view.apagarEm.slice(0, 10))} e depois são apagados.`;
  return `Os arquivos que você enviar são apagados ${view.retencaoDias} dias depois da conclusão do pedido.`;
}

export function formatMoney(value: number): string {
  return money.format(value);
}

/** "1.234,56" (sem o símbolo: o campo já mostra o prefixo R$). */
export function formatMoneyPlain(value: number): string {
  return plain.format(value);
}

/** "2026-11-12" -> "12/11/2026" (sem passar por Date, para não deslocar o dia pelo fuso). */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** Aceita "1.234,56", "1234,56" e "1234.56". Devolve null se não for um valor em reais válido. */
export function parseMoney(text: string): number | null {
  const cleaned = text.replace(/[R$\s]/g, '');
  if (!cleaned) {
    return null;
  }
  const normalized = cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned;
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  return Number(normalized);
}

const TYPE_EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** Fotos da câmera às vezes chegam sem extensão: completa pelo tipo informado pelo aparelho. */
export function nameWithExtension(file: File): string {
  const name = file.name || 'arquivo';
  if (extensionOf(name)) {
    return name;
  }
  const extension = TYPE_EXTENSION[file.type];
  return extension ? `${name}.${extension}` : name;
}

/** Iniciais para o avatar: "Ana Contabilidade" -> "AC". */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : words[0]?.[1] ?? '')).toUpperCase();
}

/** "2026-11-12" -> "12/11" (curto, para o resumo). */
export function formatDateShort(iso: string): string {
  const [, month, day] = iso.split('-');
  return `${day}/${month}`;
}

/** Verdadeiro se a data (AAAA-MM-DD) já passou, no fuso do aparelho. */
export function isPast(iso: string): boolean {
  return iso < new Date().toLocaleDateString('sv-SE');
}

/** Dias de hoje até a data (AAAA-MM-DD), no fuso do aparelho: positivo = falta, 0 = hoje, negativo = passou. */
export function daysUntil(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(year, month - 1, day) - start) / 86_400_000);
}

export function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** Cada escritório ganha uma cor própria no avatar (de 0 a 3), sempre a mesma para o mesmo nome. */
export function avatarTone(name: string): number {
  let hash = 0;
  for (const char of name) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return hash % 4;
}

/**
 * Nome curto para a lista de arquivos: nomes de câmera e de WhatsApp são enormes e quebram a linha. Mantém o começo, o fim e a
 * extensão ("WhatsApp Image 2026-…14.32.11.jpeg"); o nome inteiro fica no `title`.
 */
export function shortName(name: string, max = 30): string {
  if (name.length <= max) return name;
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : '';
  const base = extension ? name.slice(0, dot) : name;
  const room = Math.max(8, max - extension.length - 1);
  const head = Math.ceil(room * 0.6);
  const tail = room - head;
  return `${base.slice(0, head).trimEnd()}…${tail > 0 ? base.slice(-tail).trimStart() : ''}${extension}`;
}
