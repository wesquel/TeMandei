import { inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';

/** Tela com campos que podem ter alterações ainda não salvas. */
export interface TemAlteracoes {
  temAlteracoes(): boolean;
}

/** Pergunta antes de sair de uma tela com alterações não salvas (uma pergunta só, nada de bloquear). */
export const semAlteracoesPerdidas: CanDeactivateFn<TemAlteracoes> = (tela) =>
  !tela.temAlteracoes() || confirm(inject(TranslocoService).translate('comum.sairSemSalvar'));
