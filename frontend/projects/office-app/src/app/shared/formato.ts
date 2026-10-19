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

/** "há 5 min", "há 3 horas", "ontem": o suficiente para a pessoa reconhecer quando foi (depois de uma semana, a data). */
export function tempoRelativo(iso: string, agora: number = Date.now()): string {
  const segundos = Math.max(0, Math.round((agora - new Date(iso).getTime()) / 1000));
  if (segundos < 60) {
    return 'agora mesmo';
  }
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) {
    return `há ${minutos} min`;
  }
  const horas = Math.floor(minutos / 60);
  if (horas < 24) {
    return horas === 1 ? 'há 1 hora' : `há ${horas} horas`;
  }
  const dias = Math.floor(horas / 24);
  if (dias === 1) {
    return 'ontem';
  }
  return dias < 7 ? `há ${dias} dias` : new Date(iso).toLocaleDateString('pt-BR');
}

/** Endereço de loopback (a própria máquina, em desenvolvimento) vira "este computador"; o resto aparece como veio. */
export function ipAmigavel(ip: string): string {
  const loopback = ['::1', '0:0:0:0:0:0:0:1', '127.0.0.1', '::ffff:127.0.0.1'];
  return !ip ? '' : loopback.includes(ip) ? 'este computador' : ip;
}

/** "seg 19/10": o dia da semana ajuda a pessoa a conferir a data de um aviso. */
export function diaCurto(iso: string): string {
  const [ano, mes, dia] = iso.split('-').map(Number);
  const semana = new Date(ano, mes - 1, dia).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return `${semana} ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
}
