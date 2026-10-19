import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ClientsApi, Cliente } from '../core/api';
import { BackLink } from '../shared/back-link';
import { ChipsInput } from '../shared/chips-input';
import { ContactForm } from '../shared/contact-form';

/** Cria um cliente (`/clientes/novo`) ou edita um existente (`/clientes/:id`) com seus contatos. */
@Component({
  selector: 'app-client-form-page',
  imports: [ReactiveFormsModule, TranslocoPipe, ChipsInput, ContactForm, BackLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page page--narrow">
      <header class="page-header">
        <div class="page-header__text">
          <app-back-link to="/clientes" [label]="'clientes.voltar' | transloco" />
          <h1>{{ (cliente() ? 'clientes.editar' : 'clientes.novo') | transloco }}</h1>
          @if (cliente()?.arquivado) {
            <span class="an-badge an-badge-dotted an-badge-neutral">{{ 'clientes.arquivado' | transloco }}</span>
          }
        </div>
      </header>

      @if (carregando()) {
        <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
      } @else {
        @if (aviso()) {
          <p class="an-alert an-alert-success" role="status">{{ aviso() }}</p>
        }

        <form class="an-card stack" [formGroup]="form" (ngSubmit)="salvar()" novalidate>
          @if (erro()) {
            <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
          }
          <div class="an-field" [class.an-field-error]="form.controls.nome.invalid && form.controls.nome.touched">
            <label class="an-field-label" for="nome">{{ 'clientes.nome' | transloco }}</label>
            <input id="nome" class="an-input" type="text" formControlName="nome" autocomplete="off" autofocus />
            @if (form.controls.nome.invalid && form.controls.nome.touched) {
              <span class="an-field-hint an-field-hint-error">{{ 'clientes.nomeObrigatorio' | transloco }}</span>
            }
          </div>
          <div class="an-field">
            <label class="an-field-label" for="etiquetas">{{ 'clientes.etiquetas' | transloco }}</label>
            <span class="an-field-hint">{{ 'clientes.etiquetasDica' | transloco }}</span>
            <app-chips-input inputId="etiquetas" [(value)]="etiquetas" [sugestoes]="sugestoes()" [placeholder]="'clientes.etiquetasPlaceholder' | transloco" />
          </div>
          <div class="actions">
            <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="enviando()">
              {{ (enviando() ? 'comum.salvando' : 'comum.salvar') | transloco }}
            </button>
            @if (cliente(); as c) {
              @if (c.arquivado) {
                <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="enviando()" (click)="restaurar()">
                  {{ 'comum.restaurar' | transloco }}
                </button>
              } @else {
                <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="enviando()" (click)="arquivar()">
                  {{ 'comum.arquivar' | transloco }}
                </button>
              }
            }
          </div>
        </form>

        @if (cliente(); as c) {
          <h2>{{ 'clientes.contatos' | transloco }}</h2>
          @if (c.contatos.length === 0) {
            <p class="an-alert an-alert-warning">{{ 'clientes.semContatoAviso' | transloco }}</p>
          }
          @for (contato of c.contatos; track contato.id + ':' + contato.principal) {
            <app-contact-form [clienteId]="c.id" [contato]="contato" (atualizado)="cliente.set($event)" />
          }
          <app-contact-form [clienteId]="c.id" (atualizado)="cliente.set($event)" />
        } @else {
          <p class="text-muted">{{ 'clientes.contatosDepois' | transloco }}</p>
        }
      }
    </section>
  `,
})
export class ClientFormPage implements OnInit {
  private readonly api = inject(ClientsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

  protected readonly form = inject(NonNullableFormBuilder).group({
    nome: ['', [Validators.required, Validators.maxLength(160)]],
  });
  protected readonly etiquetas = signal<string[]>([]);
  protected readonly sugestoes = signal<string[]>([]);
  protected readonly cliente = signal<Cliente | null>(null);
  protected readonly carregando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');
  protected readonly aviso = signal('');

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    // As etiquetas existentes só alimentam a lista; o campo funciona sem elas.
    this.api.tags().then((tags) => this.sugestoes.set(tags), () => undefined);
    if (id) {
      try {
        this.adotar(await this.api.get(id));
      } catch (error) {
        this.erro.set((error as ApiError).detail);
      }
      if (history.state?.criado) {
        this.aviso.set(this.i18n.translate('clientes.criado'));
      }
    }
    this.carregando.set(false);
  }

  protected async salvar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const body = { nome: this.form.getRawValue().nome, etiquetas: this.etiquetas() };
    await this.executar(async () => {
      const atual = this.cliente();
      if (atual) {
        this.adotar(await this.api.update(atual.id, body));
        this.aviso.set(this.i18n.translate('clientes.salvo'));
      } else {
        const criado = await this.api.create({ ...body, contatos: [] });
        // A tela de edição é outra instância: o aviso de "criado" viaja no estado da navegação.
        await this.router.navigate(['/clientes', criado.id], { state: { criado: true } });
      }
    });
  }

  protected async arquivar(): Promise<void> {
    const atual = this.cliente();
    if (atual) {
      await this.executar(async () => this.adotar(await this.api.archive(atual.id)));
    }
  }

  protected async restaurar(): Promise<void> {
    const atual = this.cliente();
    if (atual) {
      await this.executar(async () => this.adotar(await this.api.restore(atual.id)));
    }
  }

  private adotar(cliente: Cliente): void {
    this.cliente.set(cliente);
    this.form.setValue({ nome: cliente.nome });
    this.etiquetas.set(cliente.etiquetas);
  }

  private async executar(action: () => Promise<void>): Promise<void> {
    this.erro.set('');
    this.aviso.set('');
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
