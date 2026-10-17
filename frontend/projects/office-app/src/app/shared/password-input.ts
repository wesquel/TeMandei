import { ChangeDetectionStrategy, Component, forwardRef, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * Campo de senha com o "olho" para mostrar ou esconder o que foi digitado. Funciona com `formControlName`/`formControl`
 * como um input comum; `inputId` liga o campo ao `<label for>`. O botão avisa o estado ao leitor de tela
 * (`aria-pressed`) e não tira o foco do campo.
 */
@Component({
  selector: 'app-password-input',
  imports: [Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => PasswordInput), multi: true }],
  template: `
    <div class="an-input-wrap an-input-wrap--toggle">
      @if (icon()) {
        <app-icon name="lock" />
      }
      <input
        class="an-input"
        [id]="inputId()"
        [type]="visible() ? 'text' : 'password'"
        [value]="value()"
        [attr.autocomplete]="autocomplete()"
        [disabled]="disabled()"
        autocapitalize="none"
        autocorrect="off"
        spellcheck="false"
        (input)="onInput($event)"
        (blur)="touched()"
      />
      <button
        type="button"
        class="icon-btn input-toggle"
        [attr.aria-label]="(visible() ? 'comum.ocultarSenha' : 'comum.mostrarSenha') | transloco"
        [attr.aria-pressed]="visible()"
        [disabled]="disabled()"
        (mousedown)="$event.preventDefault()"
        (click)="visible.set(!visible())"
      >
        <app-icon [name]="visible() ? 'visibility_off' : 'visibility'" />
      </button>
    </div>
  `,
})
export class PasswordInput implements ControlValueAccessor {
  readonly inputId = input('senha');
  readonly autocomplete = input('current-password');
  /** Mostra o cadeado à esquerda (telas de entrada e de cadastro). */
  readonly icon = input(false);

  protected readonly value = signal('');
  protected readonly visible = signal(false);
  protected readonly disabled = signal(false);

  private onChange: (value: string) => void = () => {};
  protected touched: () => void = () => {};

  writeValue(value: string | null): void {
    this.value.set(value ?? '');
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.touched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  protected onInput(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.value.set(text);
    this.onChange(text);
  }
}
