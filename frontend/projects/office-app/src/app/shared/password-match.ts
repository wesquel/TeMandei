import { AbstractControl, ValidationErrors } from '@angular/forms';

/**
 * Validador de grupo para telas que pedem a senha duas vezes (`senha` e `repetir`). O erro `senhasDiferentes` fica no grupo e some
 * sozinho quando as duas voltam a ser iguais, qualquer que seja o campo mexido por último.
 */
export function senhasIguais(group: AbstractControl): ValidationErrors | null {
  const senha = group.get('senha')?.value;
  const repetir = group.get('repetir')?.value;
  return repetir && senha !== repetir ? { senhasDiferentes: true } : null;
}
