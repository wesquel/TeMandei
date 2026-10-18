import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, input, output, viewChild } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';

let sequence = 0;

/**
 * Janela modal sobre o `<dialog>` nativo: o navegador cuida do foco preso dentro dela, do Esc e do fundo inerte.
 * Use dentro de um `@if`: ela abre ao ser criada e `closed` avisa quando fechou (botão, Esc ou clique fora).
 * Os botões de ação vão no slot `dialogActions`:  `<div dialogActions>…</div>`.
 *
 * Formas: `center` (confirmações), `medium` (formulário curto, como o aviso ao cliente), `wide` (visualizador de arquivo) e
 * `drawer` (painel lateral, como o histórico).
 */
@Component({
  selector: 'app-dialog',
  imports: [Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dlg
      class="dlg"
      [class.dlg--medium]="variant() === 'medium'"
      [class.dlg--wide]="variant() === 'wide'"
      [class.dlg--drawer]="variant() === 'drawer'"
      [attr.aria-labelledby]="titleId"
      (close)="closed.emit()"
      (click)="onBackdrop($event)"
    >
      <div class="dlg__panel">
        <header class="dlg__head">
          <h2 class="dlg__title" [id]="titleId">{{ title() }}</h2>
          <button type="button" class="icon-btn" [attr.aria-label]="'comum.fechar' | transloco" (click)="close()">
            <app-icon name="close" />
          </button>
        </header>
        <div class="dlg__body"><ng-content /></div>
        <footer class="dlg__foot"><ng-content select="[dialogActions]" /></footer>
      </div>
    </dialog>
  `,
})
export class Dialog implements AfterViewInit, OnDestroy {
  readonly title = input.required<string>();
  readonly variant = input<'center' | 'medium' | 'wide' | 'drawer'>('center');
  readonly closed = output<void>();

  protected readonly titleId = `dlg-title-${++sequence}`;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  ngAfterViewInit(): void {
    this.dlg().nativeElement.showModal();
  }

  ngOnDestroy(): void {
    const element = this.dlg().nativeElement;
    if (element.open) {
      element.close();
    }
  }

  close(): void {
    this.dlg().nativeElement.close();
  }

  /** Clique no fundo escurecido: o alvo é o próprio `<dialog>`, não o painel. */
  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.dlg().nativeElement) {
      this.close();
    }
  }
}
