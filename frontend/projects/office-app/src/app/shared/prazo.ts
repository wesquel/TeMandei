/**
 * Datas de prazo como texto "aaaa-mm-dd", sem fuso: o prazo é um dia do calendário, não um instante. A conta usa UTC só para
 * somar dias sem se perder no horário de verão.
 */

const PADRAO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** O dia de hoje no calendário do computador, como "aaaa-mm-dd". */
export function isoDe(data: Date): string {
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const diaDoMes = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${mes}-${diaDoMes}`;
}

export function somarDias(iso: string, dias: number): string {
  const partes = PADRAO.exec(iso);
  if (!partes) {
    throw new Error(`Data inválida: ${iso}`);
  }
  const base = Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
  return new Date(base + dias * 86_400_000).toISOString().slice(0, 10);
}

/** "2026-10-31" para "31/10/2026"; o que não é uma data fica como veio. */
export function dataBr(iso: string): string {
  return PADRAO.test(iso) ? iso.split('-').reverse().join('/') : iso;
}

/** É uma data válida entre hoje e o limite (inclusive)? Serve para liberar o botão antes de ir ao servidor. */
export function prazoPermitido(iso: string, hoje: string, limite: string): boolean {
  return PADRAO.test(iso) && iso >= hoje && iso <= limite;
}
