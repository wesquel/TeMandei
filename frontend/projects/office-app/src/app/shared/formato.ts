/** Funções de apresentação compartilhadas pelas telas do painel. */

/** Iniciais para o avatar: "Ana Souza" -> "AS"; uma palavra só usa as duas primeiras letras. */
export function iniciais(nome: string): string {
  const palavras = nome.split(/\s+/).filter((p) => /^\p{L}/u.test(p));
  if (palavras.length === 0) {
    return '?';
  }
  const primeira = palavras[0][0];
  const segunda = palavras.length > 1 ? palavras[palavras.length - 1][0] : (palavras[0][1] ?? '');
  return (primeira + segunda).toUpperCase();
}

/** Hoje no fuso do navegador, como AAAA-MM-DD (comparável com o prazo da API). */
export function hojeIso(): string {
  return new Date().toLocaleDateString('sv-SE');
}

/** Dias entre duas datas AAAA-MM-DD (positivo se `ate` é depois de `de`). */
export function diasEntre(de: string, ate: string): number {
  const [a1, m1, d1] = de.split('-').map(Number);
  const [a2, m2, d2] = ate.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}
