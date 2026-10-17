import { ChangeDetectionStrategy, Component, input, model, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * Campo de etiquetas: digite e aperte Enter (ou vírgula, se `commaCommits`); Backspace apaga a última. Bidirecional: `[(value)]`.
 * Serve também para frases curtas (as opções de "não se aplica"): sem vírgula como separador, com limite de tamanho e de quantidade.
 */
@Component({
  selector: 'app-chips-input',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chips">
      @for (chip of value(); track chip) {
        <span class="chip">
          {{ chip }}
          <button type="button" (click)="remove(chip)" [attr.aria-label]="('comum.remover' | transloco) + ': ' + chip">×</button>
        </span>
      }
      @if (value().length < maxItems()) {
        <input [id]="inputId()" type="text" [placeholder]="placeholder()" [value]="draft()" [attr.maxlength]="maxLength()"
               (input)="draft.set($any($event.target).value)" (keydown)="onKey($event)" (blur)="commit()" />
      }
    </div>
  `,
})
export class ChipsInput {
  readonly value = model<string[]>([]);
  readonly inputId = input('etiquetas');
  readonly placeholder = input('');
  readonly commaCommits = input(true);
  readonly maxLength = input<number | null>(null);
  readonly maxItems = input(Number.POSITIVE_INFINITY);
  protected readonly draft = signal('');

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' || (event.key === ',' && this.commaCommits())) {
      event.preventDefault();
      this.commit();
    } else if (event.key === 'Backspace' && this.draft() === '' && this.value().length > 0) {
      this.value.set(this.value().slice(0, -1));
    }
  }

  protected commit(): void {
    const text = (this.commaCommits() ? this.draft().replace(/,/g, ' ') : this.draft()).trim().replace(/\s+/g, ' ');
    this.draft.set('');
    if (text && this.value().length < this.maxItems() && !this.value().some((chip) => chip.toLowerCase() === text.toLowerCase())) {
      this.value.set([...this.value(), text]);
    }
  }

  protected remove(chip: string): void {
    this.value.set(this.value().filter((c) => c !== chip));
  }
}
