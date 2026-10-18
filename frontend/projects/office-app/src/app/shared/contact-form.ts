import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { Canal, ClientsApi, Cliente, Contato } from '../core/api';

/**
 * Um contato do cliente: edita um existente ou cria um novo (quando `contato` não é informado).
 * Chama a API sozinho e devolve o cliente atualizado em `(atualizado)`.
 */
@Component({
  selector: 'app-contact-form',
  imports: [ReactiveFormsModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="item-card" [formGroup]="form" (ngSubmit)="salvar()" novalidate>
      <div class="item-card__bar">
        <strong>{{ (contato() ? 'contatos.contato' : 'contatos.novoContato') | transloco }}</strong>
        @if (contato()?.principal) {
          <span class="an-badge an-badge-dotted an-badge-success">{{ 'contatos.principal' | transloco }}</span>
        }
      </div>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }
      @if (contato()?.emailInvalido) {
        <p class="an-alert an-alert-warning" role="alert">{{ 'contatos.emailInvalido' | transloco }}</p>
      }

      <div class="grid-2">
        <div class="an-field">
          <label class="an-field-label" [attr.for]="id('nome')">{{ 'contatos.nome' | transloco }}</label>
          <input [id]="id('nome')" class="an-input" type="text" formControlName="nome" autocomplete="off" />
        </div>
        <div class="an-field">
          <label class="an-field-label" [attr.for]="id('email')">{{ 'contatos.email' | transloco }}</label>
          <input [id]="id('email')" class="an-input" type="email" formControlName="email" autocomplete="off" />
        </div>
        <div class="an-field">
          <label class="an-field-label" [attr.for]="id('telefone')">{{ 'contatos.telefone' | transloco }}</label>
          <span class="an-field-hint">{{ 'contatos.telefoneDica' | transloco }}</span>
          <input [id]="id('telefone')" class="an-input" type="tel" formControlName="telefone" autocomplete="off" />
        </div>
        <div class="an-field">
          <label class="an-field-label" [attr.for]="id('canal')">{{ 'contatos.canal' | transloco }}</label>
          <select [id]="id('canal')" class="an-input" formControlName="canalPreferido">
            <option value="EMAIL">{{ 'contatos.canalEmail' | transloco }}</option>
            <option value="WHATSAPP">{{ 'contatos.canalWhatsapp' | transloco }}</option>
          </select>
        </div>
      </div>

      <div class="actions">
        <label class="check--inline">
          <input type="checkbox" formControlName="principal" /> {{ 'contatos.marcarPrincipal' | transloco }}
        </label>
        <label class="check--inline">
          <input type="checkbox" formControlName="recusouMensagens" /> {{ 'contatos.recusouMensagens' | transloco }}
        </label>
      </div>

      <div class="actions">
        <button class="an-btn an-btn-sm an-btn-primary" type="submit" [disabled]="enviando()">
          {{ (contato() ? 'contatos.salvar' : 'contatos.adicionar') | transloco }}
        </button>
        @if (contato()) {
          <button class="an-btn an-btn-sm an-btn-danger" type="button" [disabled]="enviando()" (click)="remover()">
            {{ 'comum.remover' | transloco }}
          </button>
        }
      </div>
    </form>
  `,
})
export class ContactForm implements OnInit {
  readonly clienteId = input.required<string>();
  readonly contato = input<Contato | null>(null);
  readonly atualizado = output<Cliente>();

  private readonly api = inject(ClientsApi);
  protected readonly form = inject(NonNullableFormBuilder).group({
    nome: ['', [Validators.required, Validators.maxLength(120)]],
    email: [''],
    telefone: [''],
    canalPreferido: ['EMAIL' as Canal],
    principal: [false],
    recusouMensagens: [false],
  });
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);
  private static counter = 0;
  private readonly uid = ++ContactForm.counter;

  protected id(field: string): string {
    return `contato-${this.uid}-${field}`;
  }

  ngOnInit(): void {
    const contato = this.contato();
    if (contato) {
      this.form.setValue({
        nome: contato.nome,
        email: contato.email ?? '',
        telefone: contato.telefone ?? '',
        canalPreferido: contato.canalPreferido,
        principal: contato.principal,
        recusouMensagens: contato.recusouMensagens,
      });
    }
  }

  protected async salvar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const body = {
      nome: value.nome,
      email: value.email.trim() || null,
      telefone: value.telefone.trim() || null,
      canalPreferido: value.canalPreferido,
      principal: value.principal,
      recusouMensagens: value.recusouMensagens,
    };
    await this.executar(async () => {
      const contato = this.contato();
      const cliente = contato
        ? await this.api.updateContact(this.clienteId(), contato.id, body)
        : await this.api.addContact(this.clienteId(), body);
      if (!contato) {
        this.form.reset({ nome: '', email: '', telefone: '', canalPreferido: 'EMAIL', principal: false, recusouMensagens: false });
      }
      this.atualizado.emit(cliente);
    });
  }

  protected async remover(): Promise<void> {
    const contato = this.contato();
    if (contato) {
      await this.executar(async () => this.atualizado.emit(await this.api.deleteContact(this.clienteId(), contato.id)));
    }
  }

  private async executar(action: () => Promise<void>): Promise<void> {
    this.erro.set('');
    this.enviando.set(true);
    try {
      await action();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }
}
