import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ClientsApi, Cliente, Contato } from '../core/api';
import { ContactFields } from './contact-fields';
import { ContatoForm, contatoDoForm, novoContatoForm } from './contact-model';
import { formatarTelefone } from './phone';

let sequencia = 0;

/**
 * Um contato do cliente em forma de cartão. Com `contato`, mostra o resumo (quem é, como é avisado, e-mail e telefone), deixa tornar o
 * contato o principal (um botão de rádio: ao marcar este, o principal anterior desmarca sozinho, porque só existe um) e abre a edição
 * no próprio cartão. Sem `contato`, é o cartão de "adicionar contato", já aberto. Salvar chama a API e devolve o cliente atualizado.
 */
@Component({
  selector: 'app-contact-card',
  imports: [ReactiveFormsModule, ContactFields, TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'esc($event)' },
  template: `
    <article class="contact-card" [class.contact-card--principal]="contato()?.principal" [class.contact-card--editing]="aberto()"
             [attr.aria-label]="contato()?.nome ?? ('contatos.novoContato' | transloco)">
      @if (!aberto()) {
        @let c = contato()!;
        <div class="contact-card__head">
          <div class="contact-card__who">
            <strong class="contact-card__name">{{ c.nome }}</strong>
            <span class="contact-card__badges">
              @if (c.principal) {
                <span class="an-badge an-badge-dotted an-badge-success">{{ 'contatos.principal' | transloco }}</span>
              }
              @if (c.emailInvalido) {
                <span class="an-badge an-badge-warning">{{ 'contatos.emailDevolveu' | transloco }}</span>
              }
              @if (c.recusouMensagens) {
                <span class="an-badge an-badge-neutral">{{ 'contatos.naoQuerReceber' | transloco }}</span>
              }
            </span>
          </div>
          <span class="contact-card__actions">
            <button type="button" class="an-btn an-btn-sm an-btn-secondary" [attr.data-editar]="c.nome" (click)="editar()">
              <app-icon name="edit" [size]="16" />{{ 'contatos.editar' | transloco }}
            </button>
            <button type="button" class="an-btn an-btn-sm an-btn-ghost contact-card__remove" [attr.aria-label]="('comum.remover' | transloco) + ': ' + c.nome" (click)="remover.emit(c)">
              <app-icon name="delete" [size]="16" />{{ 'comum.remover' | transloco }}
            </button>
          </span>
        </div>
        <ul class="contact-card__lines">
          @if (c.email) {
            <li [class.contact-card__preferred]="c.canalPreferido === 'EMAIL'">
              <app-icon name="mail" [size]="16" /><span>{{ c.email }}</span>
              @if (c.canalPreferido === 'EMAIL') {
                <span class="contact-card__via">{{ 'contatos.avisarPorEste' | transloco }}</span>
              }
            </li>
          }
          @if (c.telefone) {
            <li [class.contact-card__preferred]="c.canalPreferido === 'WHATSAPP'">
              <app-icon name="chat" [size]="16" /><span>{{ telefone(c.telefone) }}</span>
              @if (c.canalPreferido === 'WHATSAPP') {
                <span class="contact-card__via">{{ 'contatos.avisarPorEste' | transloco }}</span>
              }
            </li>
          }
        </ul>
        @if (!unico()) {
          <label class="contact-card__radio check--inline">
            <input type="radio" [name]="grupo()" [checked]="c.principal" [disabled]="ocupado()" (change)="tornarPrincipal.emit(c)" />
            {{ (c.principal ? 'contatos.eOPrincipal' : 'contatos.tornarPrincipal') | transloco }}
          </label>
        }
      } @else {
        <form class="stack" [formGroup]="form" (ngSubmit)="salvar()" novalidate>
          <div class="contact-card__head">
            <strong>{{ (contato() ? 'contatos.tituloEditar' : 'contatos.tituloNovo') | transloco: { nome: contato()?.nome } }}</strong>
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
          <app-contact-fields [form]="form" [prefixo]="prefixo" />
          @if (!contato()) {
            @if (haOutros()) {
              <label class="check--inline">
                <input type="checkbox" [checked]="form.controls.principal.value" (change)="form.controls.principal.setValue($any($event.target).checked)" />
                {{ 'contatos.tornarPrincipalNovo' | transloco }}
              </label>
            } @else {
              <p class="text-sm text-muted">{{ 'contatos.primeiroSeraPrincipal' | transloco }}</p>
            }
          }
          <div class="actions">
            <button class="an-btn an-btn-sm an-btn-primary" type="submit" [disabled]="enviando()">
              {{ (enviando() ? 'comum.salvando' : (contato() ? 'contatos.salvar' : 'contatos.adicionar')) | transloco }}
            </button>
            @if (contato() || podeCancelar()) {
              <button class="an-btn an-btn-sm an-btn-ghost" type="button" [disabled]="enviando()" (click)="cancelar()">{{ 'comum.cancelar' | transloco }}</button>
            }
          </div>
        </form>
      }
    </article>
  `,
})
export class ContactCard {
  readonly clienteId = input.required<string>();
  readonly contato = input<Contato | null>(null);
  /** É o único contato do cliente? Então não há o que escolher como principal. */
  readonly unico = input(false);
  /** Há outros contatos? Só então o contato novo pode pedir para ser o principal (o primeiro já é). */
  readonly haOutros = input(false);
  /** Cartão novo: pode ser fechado (não quando é o primeiro contato e o cliente ainda não tem nenhum). */
  readonly podeCancelar = input(true);
  /** Enquanto outra operação do cliente está em andamento, o rádio fica parado. */
  readonly ocupado = input(false);

  readonly atualizado = output<Cliente>();
  readonly tornarPrincipal = output<Contato>();
  readonly remover = output<Contato>();
  readonly cancelado = output<void>();

  private readonly api = inject(ClientsApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly prefixo = `contato-card-${++sequencia}`;
  protected form: ContatoForm = novoContatoForm(this.fb);
  protected readonly editando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');

  /** Sem `contato` o cartão nasce aberto, para adicionar. */
  protected aberto(): boolean {
    return this.contato() === null || this.editando();
  }

  protected grupo(): string {
    return `principal-${this.clienteId()}`;
  }

  protected telefone(valor: string | null): string {
    return formatarTelefone(valor);
  }

  protected editar(): void {
    this.form = novoContatoForm(this.fb, this.contato());
    this.erro.set('');
    this.editando.set(true);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLInputElement>('input[type=text]')?.focus());
  }

  protected cancelar(): void {
    this.erro.set('');
    if (this.contato()) {
      this.editando.set(false);
      setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('[data-editar]')?.focus());
    } else {
      this.cancelado.emit();
    }
  }

  protected esc(evento: Event): void {
    if (this.aberto() && !this.enviando() && (this.contato() || this.podeCancelar())) {
      evento.stopPropagation();
      this.cancelar();
    }
  }

  protected async salvar(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.erro.set('');
      setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
      return;
    }
    const corpo = contatoDoForm(this.form);
    this.erro.set('');
    this.enviando.set(true);
    try {
      const atual = this.contato();
      const cliente = atual
        ? await this.api.updateContact(this.clienteId(), atual.id, { ...corpo, principal: atual.principal || corpo.principal })
        : await this.api.addContact(this.clienteId(), corpo);
      if (atual) {
        this.editando.set(false);
      } else {
        this.form = novoContatoForm(this.fb);
      }
      this.atualizado.emit(cliente);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }
}
