/** Mostra um telefone em E.164 no padrão brasileiro: +5511912345678 vira (11) 91234-5678. Outros países ficam como estão. */
export function formatarTelefone(valor: string | null | undefined): string {
  if (!valor) {
    return '';
  }
  const digits = valor.replace(/\D/g, '');
  if (valor.startsWith('+55') && (digits.length === 12 || digits.length === 13)) {
    const ddd = digits.slice(2, 4);
    const numero = digits.slice(4);
    const corte = numero.length - 4;
    return `(${ddd}) ${numero.slice(0, corte)}-${numero.slice(corte)}`;
  }
  return valor;
}
