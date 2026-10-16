import { ChangeDetectionStrategy, Component, input, model, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** Campo de etiquetas: digite e aperte Enter ou vírgula; Backspace apaga a última. Bidirecional: `[(value)]`. */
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
      <input [id]="inputId()" type="text" [placeholder]="placeholder()" [value]="draft()"
             (input)="draft.set($any($event.target).value)" (keydown)="onKey($event)" (blur)="commit()" />
    </div>
  `,
})
export class ChipsInput {
  readonly value = model<string[]>([]);
  readonly inputId = input('etiquetas');
  readonly placeholder = input('');
  protected readonly draft = signal('');

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      this.commit();
    } else if (event.key === 'Backspace' && this.draft() === '' && this.value().length > 0) {
      this.value.set(this.value().slice(0, -1));
    }
  }

  protected commit(): void {
    const text = this.draft().replace(/,/g, ' ').trim().replace(/\s+/g, ' ');
    this.draft.set('');
    if (text && !this.value().some((chip) => chip.toLowerCase() === text.toLowerCase())) {
      this.value.set([...this.value(), text]);
    }
  }

  protected remove(chip: string): void {
    this.value.set(this.value().filter((c) => c !== chip));
  }
}
