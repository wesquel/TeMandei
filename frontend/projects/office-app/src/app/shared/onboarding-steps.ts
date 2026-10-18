import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { PassoOnboarding } from '../core/api';

/** Para onde cada passo leva. */
const ROTAS: Record<PassoOnboarding['codigo'], string> = {
  CLIENTE: '/clientes/novo',
  SOLICITACAO: '/solicitacoes/nova',
  ENVIO: '/solicitacoes',
};

/** Os três primeiros passos, cada um marcado como feito ou com o atalho para fazê-lo. */
@Component({
  selector: 'app-onboarding-steps',
  imports: [RouterLink, TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="steps" aria-label="{{ 'onboarding.titulo' | transloco }}">
      @for (p of passos(); track p.codigo) {
        <li [class.steps__done]="p.feito" [attr.data-step]="p.codigo">
          <strong>{{ 'onboarding.passos.' + p.codigo + '.titulo' | transloco }}</strong>
          <span class="text-sm text-muted">{{ 'onboarding.passos.' + p.codigo + '.texto' | transloco }}</span>
          @if (p.feito) {
            <span class="steps__ok"><app-icon name="check_circle" [size]="16" />{{ 'onboarding.feito' | transloco }}</span>
          } @else {
            <a [routerLink]="rota(p)" class="row__action">{{ 'onboarding.passos.' + p.codigo + '.acao' | transloco }}
              <app-icon name="chevron_right" [size]="16" /></a>
          }
        </li>
      }
    </ol>
  `,
})
export class OnboardingSteps {
  readonly passos = input.required<PassoOnboarding[]>();

  protected rota(p: PassoOnboarding): string {
    return ROTAS[p.codigo];
  }
}
