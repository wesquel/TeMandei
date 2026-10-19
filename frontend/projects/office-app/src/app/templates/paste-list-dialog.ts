import { ChangeDetectionStrategy, Component, computed, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ItemModelo } from '../core/api';
import { Dialog } from '../shared/dialog';
import { itensDeUmaLista } from './modelo-form';

/** "Colar uma lista": uma linha por item. Cada linha vira um item de arquivo obrigatório, que a pessoa ajusta depois se quiser. */
@Component({
  selector: 'app-paste-list-dialog',
  imports: [Dialog, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog [title]="'modelos.colar.titulo' | transloco" variant="medium" (closed)="closed.emit()">
      <div class="an-field">
        <label class="an-field-label" for="colar-texto">{{ 'modelos.colar.rotulo' | transloco }}</label>
        <span class="an-field-hint">{{ 'modelos.colar.dica' | transloco }}</span>
        <textarea
          id="colar-texto"
          class="an-input"
          rows="9"
          autofocus
          [placeholder]="'modelos.colar.exemplo' | transloco"
          [value]="texto()"
          (input)="texto.set($any($event.target).value)"
        ></textarea>
      </div>
      <p class="text-sm text-muted" aria-live="polite">{{ 'modelos.colar.contagem' | transloco: { n: itens().length } }}</p>
      <div dialogActions>
        <button type="button" class="an-btn an-btn-md an-btn-secondary" (click)="closed.emit()">{{ 'comum.cancelar' | transloco }}</button>
        <button type="button" class="an-btn an-btn-md an-btn-primary" id="colar-adicionar" [disabled]="itens().length === 0" (click)="adicionar.emit(itens())">
          {{ 'modelos.colar.adicionar' | transloco: { n: itens().length } }}
        </button>
      </div>
    </app-dialog>
  `,
})
export class PasteListDialog {
  readonly adicionar = output<ItemModelo[]>();
  readonly closed = output<void>();

  protected readonly texto = signal('');
  protected readonly itens = computed(() => itensDeUmaLista(this.texto()));
}
