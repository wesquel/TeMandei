import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, untracked } from '@angular/core';
import { Icon } from '@design/icon';
import { ItemPanel } from './item-panel';
import { Session } from './session';
import { Story } from './story';
import { Summary } from './summary';

/** O dedo precisa andar pelo menos isto (em px) para virar um "passar de etapa". */
const SWIPE_MIN = 70;

/**
 * A fita de etapas: cada etapa ocupa a tela inteira e a fita desliza para o lado quando a pessoa avança (ou volta). A página
 * nunca rola; só uma etapa comprida (muitos arquivos, instrução longa) rola por dentro. As etapas fora da tela ficam `inert`
 * (sem foco e fora do leitor de tela). Arrastar o dedo ou as setas do teclado também passam de etapa.
 */
@Component({
  selector: 'app-track',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ItemPanel, Story, Summary, Icon],
  host: { '(touchstart)': 'touchStart($event)', '(touchend)': 'touchEnd($event)', '(keydown)': 'keydown($event)' },
  template: `
    <div class="track__strip" [style.transform]="'translateX(' + session.index() * -100 + '%)'">
      @for (panel of session.panels(); track panel.key; let i = $index) {
        <section
          class="track__panel"
          [class.track__panel--on]="i === session.index()"
          [attr.inert]="i === session.index() ? null : ''"
          [attr.aria-label]="'Etapa ' + (i + 1) + ' de ' + session.panels().length + ': ' + session.label(panel)"
          [attr.data-panel]="panel.kind"
        >
          @switch (panel.kind) {
            @case ('item') {
              @if (session.itemOf(panel); as item) {
                <app-item-panel [item]="item" />
              }
            }
            @case ('resumo') {
              <app-summary />
            }
            @case ('ola') {
              <app-story kind="ola" />
            }
            @case ('obrigatorios') {
              <app-story kind="obrigatorios" />
            }
            @case ('fechamento') {
              <app-story kind="fechamento" />
            }
            @case ('opcionais') {
              <app-story kind="opcionais" />
            }
          }
        </section>
      }
    </div>
    @if (session.toast(); as text) {
      <p class="track__toast" role="status"><app-icon name="check_circle" [size]="18" />{{ text }}</p>
    }
  `,
})
export class Track {
  protected readonly session = inject(Session);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private startX = 0;
  private startY = 0;
  private first = true;

  constructor() {
    // A cada troca de etapa, o foco vai para o título dela (o leitor de tela anuncia a etapa nova). Não rouba o foco na abertura.
    effect(() => {
      this.session.index();
      untracked(() => {
        if (this.first) {
          this.first = false;
          return;
        }
        setTimeout(() => {
          this.host.nativeElement.querySelector<HTMLElement>('.track__panel--on [data-panel-title]')?.focus({ preventScroll: true });
        });
      });
    });
  }

  protected touchStart(event: TouchEvent): void {
    this.startX = event.changedTouches[0].clientX;
    this.startY = event.changedTouches[0].clientY;
  }

  protected touchEnd(event: TouchEvent): void {
    const dx = event.changedTouches[0].clientX - this.startX;
    const dy = event.changedTouches[0].clientY - this.startY;
    // Só conta o gesto claramente horizontal (rolar a etapa para baixo não passa de etapa).
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) {
      if (this.session.canAdvance()) this.session.next();
    } else {
      this.session.prev();
    }
  }

  protected keydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]') || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowRight' && this.session.canAdvance()) {
      this.session.next();
    } else if (event.key === 'ArrowLeft') {
      this.session.prev();
    }
  }
}
