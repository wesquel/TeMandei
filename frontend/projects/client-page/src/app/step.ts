import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Icon } from '@design/icon';
import { ItemCard } from './item-card';
import { Session, isProvided } from './session';

/**
 * Um item por vez: o que pedir, onde achar, o campo para responder e um botão para seguir. Primeiro os obrigatórios, depois
 * os opcionais. Responder um item que não pede mais nada (texto, valor, data, sim ou não, "não se aplica") já avança sozinho.
 */
@Component({
  selector: 'app-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ItemCard, Icon],
  template: `
    @if (session.current(); as item) {
      <div class="step">
        <div class="step__top">
          <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="session.go('lista')">
            <app-icon name="arrow_back" [size]="18" />Todos os itens
          </button>
          <span class="step__counter">{{ counter() }}</span>
        </div>
        <div class="an-progress an-progress--thin">
          <div class="an-progress-track" role="progressbar" [attr.aria-label]="counter()" aria-valuemin="0"
               [attr.aria-valuemax]="group().length" [attr.aria-valuenow]="position()">
            <div class="an-progress-fill" [style.width.%]="progress()"></div>
          </div>
        </div>

        @if (!item.obrigatorio && item.status !== 'CORRECAO_PEDIDA') {
          <p class="step__optional"><app-icon name="info" [size]="18" />Este item é opcional. Se não tiver agora, pode pular.</p>
        }

        <app-item [item]="item" [guided]="true" [readonly]="readonly()" (done)="saved()" />

        @if (saved$()) {
          <p class="step__saved" role="status"><app-icon name="check_circle" [size]="18" />Salvo! Indo para o próximo…</p>
        }

        <div class="step-footer">
          @if (provided()) {
            <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="session.advance()">
              Continuar<app-icon name="arrow_forward" [size]="20" />
            </button>
          } @else {
            <button type="button" class="an-btn an-btn-md an-btn-secondary an-btn-block" (click)="session.advance()">
              Pular por enquanto
            </button>
          }
        </div>
      </div>
    }
  `,
})
export class Step {
  protected readonly session = inject(Session);
  protected readonly saved$ = signal(false);

  protected readonly readonly = computed(() => this.session.view()?.status === 'CONCLUIDA');
  protected readonly provided = computed(() => {
    const item = this.session.current();
    return !!item && isProvided(item);
  });
  protected readonly group = computed(() => (this.session.current()?.obrigatorio ? this.session.required() : this.session.optional()));
  /** Posição do item no grupo, de 1 em diante. */
  protected readonly position = computed(() => this.group().findIndex((i) => i.id === this.session.currentId()) + 1);
  protected readonly progress = computed(() => (this.group().length > 0 ? (this.position() / this.group().length) * 100 : 0));
  protected readonly counter = computed(() => {
    const kind = this.session.current()?.obrigatorio ? 'Obrigatório' : 'Opcional';
    return `${kind} · ${this.position()} de ${this.group().length}`;
  });

  /** O item foi resolvido: mostra um instante o "salvo" e segue para o próximo (se a pessoa ainda estiver neste item). */
  protected saved(): void {
    const id = this.session.currentId();
    this.saved$.set(true);
    setTimeout(() => {
      this.saved$.set(false);
      if (this.session.currentId() === id && this.session.screen() === 'passo') {
        this.session.advance();
      }
    }, 700);
  }
}
