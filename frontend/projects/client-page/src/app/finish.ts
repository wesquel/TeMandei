import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@design/icon';
import { plural } from './format';
import { Session } from './session';

/**
 * Fim dos obrigatórios: agradece, diz o que acontece agora e oferece os opcionais, sem obrigar. Quem ainda tem
 * obrigatório pendente (pulou algum) é avisado e volta para o que falta.
 */
@Component({
  selector: 'app-finish',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (session.view(); as view) {
      <section class="an-card finish" aria-labelledby="fim-titulo">
        @if (session.pendingRequired() === 0) {
          <span class="finish__icon"><app-icon name="celebration" [size]="32" /></span>
          <h1 id="fim-titulo">Obrigatórios enviados, obrigado!</h1>
          <p class="text-muted">
            {{ view.escritorioNome }} vai conferir o que você mandou e avisa se precisar de alguma correção. Você já pode fechar
            esta página; se lembrar de algo, é só voltar pelo mesmo link.
          </p>
          @if (session.pendingOptional() > 0) {
            <div class="finish__optional">
              <p>
                Ainda {{ session.pendingOptional() === 1 ? 'há 1 item opcional' : 'há ' + session.pendingOptional() + ' itens opcionais' }}.
                Eles ajudam, mas você pode deixar para depois.
              </p>
              <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="session.continue()">
                Enviar os opcionais<app-icon name="arrow_forward" [size]="20" />
              </button>
            </div>
          }
          <button type="button" class="an-btn an-btn-md an-btn-secondary an-btn-block" (click)="session.go('lista')">
            Ver o resumo do envio
          </button>
        } @else {
          <span class="finish__icon finish__icon--warn"><app-icon name="flag" [size]="32" /></span>
          <h1 id="fim-titulo">Ainda {{ missing() }}</h1>
          <p class="text-muted">Você pulou alguns itens obrigatórios. Volte a eles quando puder; o escritório só consegue conferir com tudo em mãos.</p>
          <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="session.continue()">
            Voltar ao que falta<app-icon name="arrow_forward" [size]="20" />
          </button>
          <button type="button" class="an-btn an-btn-md an-btn-secondary an-btn-block" (click)="session.go('lista')">
            Ver todos os itens
          </button>
        }
      </section>
    }
  `,
})
export class Finish {
  protected readonly session = inject(Session);

  protected readonly missing = computed(() => {
    const n = this.session.pendingRequired();
    return `${plural(n, 'falta', 'faltam')} ${n} ${plural(n, 'item obrigatório', 'itens obrigatórios')}`;
  });
}
