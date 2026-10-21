import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ContatoForm, erroDoContato } from './contact-model';

let sequencia = 0;

/**
 * Os campos de um contato (nome, e-mail, telefone, "avisar por" e "pediu para não receber"), com o erro de cada campo embaixo dele.
 * Não tem botões nem chama a API: quem usa decide o que fazer ao salvar. Usado ao criar o primeiro contato junto do cliente, ao
 * adicionar outro contato e ao editar um existente.
 */
@Component({
  selector: 'app-contact-fields',
  imports: [ReactiveFormsModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="contact-fields" [formGroup]="form()">
      <div class="grid-2">
        <div class="an-field" [class.an-field-error]="!!erro('nome')">
          <label class="an-field-label" [attr.for]="id('nome')">{{ 'contatos.nome' | transloco }}</label>
          <input [id]="id('nome')" class="an-input" type="text" formControlName="nome" autocomplete="off" maxlength="120"
                 [attr.aria-invalid]="!!erro('nome')" [attr.aria-describedby]="erro('nome') ? id('nome') + '-erro' : null" />
          @if (erro('nome'); as e) {
            <span class="an-field-hint an-field-hint-error" [id]="id('nome') + '-erro'" role="alert">{{ e | transloco }}</span>
          }
        </div>
        <div class="an-field" [class.an-field-error]="!!erro('email')">
          <label class="an-field-label" [attr.for]="id('email')">{{ 'contatos.email' | transloco }}</label>
          <input [id]="id('email')" class="an-input" type="email" inputmode="email" formControlName="email" autocomplete="off" maxlength="200"
                 [attr.aria-invalid]="!!erro('email')" [attr.aria-describedby]="erro('email') ? id('email') + '-erro' : null" />
          @if (erro('email'); as e) {
            <span class="an-field-hint an-field-hint-error" [id]="id('email') + '-erro'" role="alert">{{ e | transloco }}</span>
          }
        </div>
        <div class="an-field" [class.an-field-error]="!!erro('telefone')">
          <label class="an-field-label" [attr.for]="id('telefone')">{{ 'contatos.telefone' | transloco }}</label>
          <input [id]="id('telefone')" class="an-input" type="tel" inputmode="tel" formControlName="telefone" autocomplete="off" maxlength="30"
                 placeholder="(11) 91234-5678" [attr.aria-invalid]="!!erro('telefone')"
                 [attr.aria-describedby]="id('telefone') + (erro('telefone') ? '-erro' : '-dica')" />
          @if (erro('telefone'); as e) {
            <span class="an-field-hint an-field-hint-error" [id]="id('telefone') + '-erro'" role="alert">{{ e | transloco }}</span>
          } @else {
            <span class="an-field-hint" [id]="id('telefone') + '-dica'">{{ 'contatos.telefoneDica' | transloco }}</span>
          }
        </div>
        <div class="an-field" [class.an-field-error]="!!erro('canal')">
          <label class="an-field-label" [attr.for]="id('canal')">{{ 'contatos.canal' | transloco }}</label>
          <select [id]="id('canal')" class="an-input" formControlName="canalPreferido" [attr.aria-invalid]="!!erro('canal')"
                  [attr.aria-describedby]="erro('canal') ? id('canal') + '-erro' : null">
            <option value="EMAIL">{{ 'contatos.canalEmail' | transloco }}</option>
            <option value="WHATSAPP">{{ 'contatos.canalWhatsapp' | transloco }}</option>
          </select>
          @if (erro('canal'); as e) {
            <span class="an-field-hint an-field-hint-error" [id]="id('canal') + '-erro'" role="alert">{{ e | transloco }}</span>
          }
        </div>
      </div>
      <label class="check--inline">
        <input type="checkbox" formControlName="recusouMensagens" /> {{ 'contatos.recusouMensagens' | transloco }}
      </label>
    </div>
  `,
})
export class ContactFields {
  readonly form = input.required<ContatoForm>();
  /** Prefixo dos ids, para vários contatos na mesma tela não repetirem `id`. */
  readonly prefixo = input(`contato-${++sequencia}`);

  protected id(campo: string): string {
    return `${this.prefixo()}-${campo}`;
  }

  protected erro(campo: 'nome' | 'email' | 'telefone' | 'canal'): string | null {
    return erroDoContato(this.form(), campo);
  }
}
