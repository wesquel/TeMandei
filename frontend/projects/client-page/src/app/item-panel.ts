import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@design/icon';
import { PublicItem } from './api';
import { ItemCard } from './item-card';
import { Session } from './session';

/** Quanto tempo o "Salvo!" fica na tela antes de a fita deslizar para a próxima etapa. */
const SAVED_PAUSE_MS = 700;

/**
 * Etapa de um item: o que pedir, onde achar e o campo para responder. Responder um item que não pede mais nada (texto, valor,
 * data, sim ou não, "não se aplica") já avança sozinho; arquivo mostra "Continuar" na barra de ações depois do envio.
 */
@Component({
  selector: 'app-item-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ItemCard, Icon],
  template: `
    @if (!item().obrigatorio && item().status !== 'CORRECAO_PEDIDA') {
      <p class="step__optional"><app-icon name="info" [size]="18" />Este item é opcional. Se não tiver agora, pode pular.</p>
    }
    <app-item [item]="item()" [guided]="true" [readonly]="readonly()" (done)="saved()" />
  `,
})
export class ItemPanel {
  private readonly session = inject(Session);
  readonly item = input.required<PublicItem>();

  protected readonly readonly = computed(() => this.session.readonly());

  /** O item foi resolvido: mostra um instante o "salvo" e segue (se a pessoa ainda estiver nesta etapa). */
  protected saved(): void {
    const id = this.item().id;
    this.session.toast.set('Salvo! Indo para o próximo…');
    setTimeout(() => {
      if (this.session.currentItem()?.id === id) {
        this.session.advance();
      }
      this.session.toast.set(null);
    }, SAVED_PAUSE_MS);
  }
}
