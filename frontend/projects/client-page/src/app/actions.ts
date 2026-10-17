import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@design/icon';
import { Session, isProvided } from './session';

type Move = 'next' | 'advance' | 'continue';

interface Primary {
  label: string;
  /** primary: ação principal · secondary: o botão do item que a pessoa ainda não respondeu ("Pular por enquanto"). */
  style: 'primary' | 'secondary';
  move: Move;
  arrow: boolean;
}

/**
 * Barra de ações fixa no rodapé: voltar à etapa anterior e o botão que leva à próxima. O texto do botão muda conforme a etapa
 * ("Começar", "Pular por enquanto", "Continuar", "Corrigir o que foi pedido"). Fica fora da área que rola.
 */
@Component({
  selector: 'app-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <div class="actions-bar">
      @if (!session.isFirst()) {
        @if (primary(); as p) {
          <button type="button" class="an-btn an-btn-lg an-btn-secondary actions-bar__back" aria-label="Voltar" (click)="session.prev()">
            <app-icon name="arrow_back" [size]="20" />
          </button>
        } @else {
          <button type="button" class="an-btn an-btn-lg an-btn-secondary an-btn-block" (click)="session.prev()">
            <app-icon name="arrow_back" [size]="20" />Voltar
          </button>
        }
      }
      @if (primary(); as p) {
        <button
          type="button"
          [class]="'an-btn an-btn-lg an-btn-' + p.style + ' an-btn-block actions-bar__main'"
          (click)="go(p.move)"
        >
          {{ p.label }}@if (p.arrow) {<app-icon name="arrow_forward" [size]="20" />}
        </button>
      }
    </div>
  `,
})
export class Actions {
  protected readonly session = inject(Session);

  protected readonly primary = computed<Primary | null>(() => {
    const session = this.session;
    const panel = session.panel();
    if (!panel) return null;
    const next = (label: string, arrow = true): Primary => ({ label, style: 'primary', move: 'next', arrow });
    switch (panel.kind) {
      case 'ola':
        return next('Próximo');
      case 'obrigatorios':
        return next('Começar');
      case 'opcionais':
        return next('Enviar os opcionais');
      case 'fechamento':
        if (session.corrections().length > 0) return { label: 'Corrigir agora', style: 'primary', move: 'continue', arrow: true };
        if (session.pendingRequired() > 0) return { label: 'Voltar ao que falta', style: 'primary', move: 'continue', arrow: true };
        return next('Próximo');
      case 'item': {
        const item = session.currentItem();
        if (session.readonly()) return next('Próximo');
        return item && isProvided(item)
          ? { label: 'Continuar', style: 'primary', move: 'advance', arrow: true }
          : { label: 'Pular por enquanto', style: 'secondary', move: 'advance', arrow: false };
      }
      default: {
        // Resumo: leva ao que ainda pede algo, se houver.
        const todo = session.readonly() ? null : session.nextAction();
        if (!todo) return null;
        const label =
          todo.status === 'CORRECAO_PEDIDA' ? 'Corrigir o que foi pedido' : todo.obrigatorio ? 'Voltar ao que falta' : 'Enviar os opcionais';
        return { label, style: 'primary', move: 'continue', arrow: true };
      }
    }
  });

  protected go(move: Move): void {
    if (move === 'next') this.session.next();
    else if (move === 'advance') this.session.advance();
    else this.session.continue();
  }
}
