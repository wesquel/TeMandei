import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

let sequence = 0;

/**
 * Um tema da tela num cartão só: título, descrição curta, o conteúdo e o PRÓPRIO botão Salvar, que só fica ativo quando algo
 * mudou. Todas as telas de configuração usam este cartão, para o salvar ser sempre igual. O conteúdo não pode ter outro `<form>`.
 * Um selo opcional vai no slot `cardBadge`. Sem `editavel`, o cartão não mostra o rodapé (somente leitura ou só com ações).
 */
@Component({
  selector: 'app-section-card',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="an-card section-card" [attr.aria-labelledby]="titleId" [attr.data-cartao]="cartao()" (submit)="enviar($event)" novalidate>
      <header class="section-card__head">
        <h2 [id]="titleId">{{ title() }}</h2>
        <span class="section-card__badge"><ng-content select="[cardBadge]" /></span>
      </header>
      @if (description()) {
        <p class="text-muted text-sm section-card__desc">{{ description() }}</p>
      }
      <div class="section-card__body"><ng-content /></div>
      @if (editavel()) {
        <footer class="section-card__foot">
          @if (dirty()) {
            <span class="text-sm text-muted" data-nao-salvo>{{ 'comum.alteracoesNaoSalvas' | transloco }}</span>
          }
          <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="!dirty() || saving()">
            {{ (saving() ? 'comum.salvando' : 'comum.salvar') | transloco }}
          </button>
        </footer>
      }
    </form>
  `,
})
export class SectionCard {
  readonly title = input.required<string>();
  readonly description = input('');
  /** Algo mudou desde a última gravação? */
  readonly dirty = input(false);
  readonly saving = input(false);
  readonly editavel = input(true);
  /** Nome do cartão, para os testes e para achar o botão Salvar certo. */
  readonly cartao = input('');
  readonly save = output<void>();

  protected readonly titleId = `cartao-${++sequence}`;

  protected enviar(evento: Event): void {
    evento.preventDefault();
    if (this.dirty() && !this.saving()) {
      this.save.emit();
    }
  }
}
