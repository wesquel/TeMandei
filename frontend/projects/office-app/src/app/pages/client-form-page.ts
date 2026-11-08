import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ClientsApi, Cliente, Contato } from '../core/api';
import { TemAlteracoes } from '../core/unsaved.guard';
import { BackLink } from '../shared/back-link';
import { ChipsInput } from '../shared/chips-input';
import { ContactCard } from '../shared/contact-card';
import { ContactFields } from '../shared/contact-fields';
import { contatoDoForm, contatoEmBranco, entradaDoContato, novoContatoForm } from '../shared/contact-model';
import { Dialog } from '../shared/dialog';
import { SectionCard } from '../shared/section-card';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo do cadastro de um cliente novo (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="cliente-nome"]', titulo: 'tour.clienteNovo.nome.titulo', texto: 'tour.clienteNovo.nome.texto' },
  { alvo: '[data-tour="cliente-etiquetas"]', titulo: 'tour.clienteNovo.etiquetas.titulo', texto: 'tour.clienteNovo.etiquetas.texto' },
  { alvo: '[data-tour="cliente-contato"]', titulo: 'tour.clienteNovo.contato.titulo', texto: 'tour.clienteNovo.contato.texto' },
  { alvo: '[data-tour="cliente-criar"]', titulo: 'tour.clienteNovo.criar.titulo', texto: 'tour.clienteNovo.criar.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/** Passo a passo da edição de um cliente; os passos de pedir documentos e de arquivar só entram quando existem (ver `passosEditar`). */
const PASSOS_TOUR_EDITAR: PassoDoTour[] = [
  { alvo: '[data-cartao="cliente"]', titulo: 'tour.clienteEditar.dados.titulo', texto: 'tour.clienteEditar.dados.texto' },
  { alvo: '[data-tour="cliente-contatos"]', titulo: 'tour.clienteEditar.contatos.titulo', texto: 'tour.clienteEditar.contatos.texto' },
  { alvo: '[data-tour="cliente-solicitar"]', titulo: 'tour.clienteEditar.solicitar.titulo', texto: 'tour.clienteEditar.solicitar.texto' },
  { alvo: '[data-tour="cliente-arquivar"]', titulo: 'tour.clienteEditar.arquivar.titulo', texto: 'tour.clienteEditar.arquivar.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/**
 * Cria um cliente (`/clientes/novo`, já com o primeiro contato, se a pessoa quiser) ou edita um existente (`/clientes/:id`).
 * Na edição: os dados do cliente num cartão com o próprio Salvar (só ativo quando algo mudou) e os contatos em cartões, com o
 * contato principal escolhido por um botão de rádio, edição no próprio cartão e confirmação antes de remover.
 */
@Component({
  selector: 'app-client-form-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, ChipsInput, BackLink, Icon, SectionCard, ContactCard, ContactFields, Dialog, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <app-back-link to="/clientes" [label]="'clientes.voltar' | transloco" />
          <h1>{{ cliente()?.nome ?? ('clientes.novo' | transloco) }}</h1>
          @if (cliente()?.arquivado) {
            <span class="an-badge an-badge-dotted an-badge-neutral">{{ 'clientes.arquivado' | transloco }}</span>
          }
        </div>
        <div class="actions">
          @if (cliente(); as c) {
            @if (!c.arquivado && c.contatos.length > 0) {
              <a class="an-btn an-btn-md an-btn-primary" id="nova-solicitacao" data-tour="cliente-solicitar" routerLink="/solicitacoes/nova" [queryParams]="{ cliente: c.id }">
                <app-icon name="add" [size]="18" />{{ 'clientes.novaSolicitacao' | transloco }}
              </a>
            }
          }
          @if (novo) {
            <app-tour-ajuda tourId="cliente-novo" [passos]="passosTour" [pronto]="!carregando()" />
          } @else if (cliente()) {
            <app-tour-ajuda tourId="cliente-editar" [passos]="passosEditar()" />
          }
        </div>
      </header>

      @if (carregando()) {
        <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
      } @else {
        @if (aviso()) {
          <p class="an-alert an-alert-success" role="status" data-aviso>{{ aviso() }}</p>
        }
        @if (erro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
        }

        @if (cliente(); as c) {
          @if (c.arquivado) {
            <div class="an-alert an-alert-warning archived-banner" role="status">
              <span>{{ 'clientes.arquivadoAviso' | transloco }}</span>
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="enviando()" (click)="restaurar()">{{ 'comum.restaurar' | transloco }}</button>
            </div>
          }

          <app-section-card [title]="'clientes.dadosTitulo' | transloco" [description]="'clientes.dadosDescricao' | transloco"
                            cartao="cliente" [dirty]="alterado()" [saving]="enviando()" (save)="salvar()">
            <div class="stack">
              <div class="an-field" [class.an-field-error]="nome.invalid && nome.touched">
                <label class="an-field-label" for="nome">{{ 'clientes.nome' | transloco }}</label>
                <input id="nome" class="an-input" type="text" [formControl]="nome" autocomplete="off" maxlength="160"
                       [attr.aria-invalid]="nome.invalid && nome.touched" />
                @if (nome.invalid && nome.touched) {
                  <span class="an-field-hint an-field-hint-error" role="alert">{{ 'clientes.nomeObrigatorio' | transloco }}</span>
                }
              </div>
              <div class="an-field">
                <label class="an-field-label" for="etiquetas">{{ 'clientes.etiquetas' | transloco }}</label>
                <span class="an-field-hint">{{ 'clientes.etiquetasDica' | transloco }}</span>
                <app-chips-input inputId="etiquetas" [value]="etiquetas()" (valueChange)="mudarEtiquetas($event)" [sugestoes]="sugestoes()"
                                 [placeholder]="'clientes.etiquetasPlaceholder' | transloco" />
              </div>
            </div>
          </app-section-card>

          <section class="stack" data-tour="cliente-contatos" aria-labelledby="titulo-contatos">
            <div class="contacts-head">
              <h2 id="titulo-contatos">{{ 'clientes.contatosTitulo' | transloco: { n: c.contatos.length } }}</h2>
              @if (c.contatos.length > 1) {
                <span class="text-sm text-muted">{{ 'contatos.ajudaPrincipal' | transloco }}</span>
              }
            </div>

            @if (c.contatos.length === 0) {
              <p class="an-alert an-alert-warning">{{ 'clientes.semContatoAviso' | transloco }}</p>
            }

            <div class="stack contact-list" role="radiogroup" [attr.aria-label]="'contatos.grupoPrincipal' | transloco">
              @for (contato of c.contatos; track contato.id) {
                <app-contact-card
                  [clienteId]="c.id"
                  [contato]="contato"
                  [unico]="c.contatos.length === 1"
                  [ocupado]="mudandoPrincipal()"
                  (atualizado)="contatoSalvo($event, 'contatos.salvo')"
                  (tornarPrincipal)="tornarPrincipal($event)"
                  (remover)="alvoRemocao.set($event)"
                />
              }
            </div>

            @if (adicionando() || c.contatos.length === 0) {
              <app-contact-card
                [clienteId]="c.id"
                [haOutros]="c.contatos.length > 0"
                [podeCancelar]="c.contatos.length > 0"
                (atualizado)="contatoSalvo($event, 'contatos.adicionado'); adicionando.set(false)"
                (cancelado)="fecharAdicao()"
              />
            } @else {
              <div>
                <button class="an-btn an-btn-md an-btn-secondary" type="button" id="adicionar-contato" (click)="adicionando.set(true)">
                  <app-icon name="add" [size]="18" />{{ 'contatos.novoContato' | transloco }}
                </button>
              </div>
            }
          </section>

          @if (!c.arquivado) {
            <details class="danger-details" data-tour="cliente-arquivar">
              <summary>{{ 'clientes.arquivarTitulo' | transloco }}</summary>
              <div class="stack danger-details__body">
                <p class="text-sm text-muted">{{ 'clientes.arquivarTexto' | transloco }}</p>
                <div>
                  <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="enviando()" (click)="arquivar()">{{ 'comum.arquivar' | transloco }}</button>
                </div>
              </div>
            </details>
          }

          @if (alvoRemocao(); as alvo) {
            <app-dialog [title]="'contatos.removerTitulo' | transloco: { nome: alvo.nome }" (closed)="alvoRemocao.set(null)">
              <p>{{ 'contatos.removerTexto' | transloco }}</p>
              @if (alvo.principal && c.contatos.length > 1) {
                <p class="text-sm text-muted">{{ 'contatos.removerPrincipalTexto' | transloco }}</p>
              }
              <div dialogActions>
                <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="alvoRemocao.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                <span class="dlg__spacer"></span>
                <button class="an-btn an-btn-md an-btn-danger" type="button" id="confirmar-remocao" [disabled]="enviando()" (click)="removerContato(alvo)">
                  {{ 'contatos.removerConfirmar' | transloco }}
                </button>
              </div>
            </app-dialog>
          }
        } @else {
          <form class="stack" [formGroup]="formNovo" (ngSubmit)="criar()" novalidate>
            <div class="an-card stack">
              <div class="an-field" data-tour="cliente-nome" [class.an-field-error]="nome.invalid && nome.touched">
                <label class="an-field-label" for="nome">{{ 'clientes.nome' | transloco }}</label>
                <input id="nome" class="an-input" type="text" [formControl]="nome" autocomplete="off" maxlength="160" autofocus
                       [attr.aria-invalid]="nome.invalid && nome.touched" />
                @if (nome.invalid && nome.touched) {
                  <span class="an-field-hint an-field-hint-error" role="alert">{{ 'clientes.nomeObrigatorio' | transloco }}</span>
                }
              </div>
              <div class="an-field" data-tour="cliente-etiquetas">
                <label class="an-field-label" for="etiquetas">{{ 'clientes.etiquetas' | transloco }}</label>
                <span class="an-field-hint">{{ 'clientes.etiquetasDica' | transloco }}</span>
                <app-chips-input inputId="etiquetas" [value]="etiquetas()" (valueChange)="mudarEtiquetas($event)" [sugestoes]="sugestoes()"
                                 [placeholder]="'clientes.etiquetasPlaceholder' | transloco" />
              </div>
            </div>

            <div class="an-card stack" data-tour="cliente-contato" aria-labelledby="titulo-primeiro-contato">
              <div>
                <h2 id="titulo-primeiro-contato">{{ 'clientes.primeiroContato' | transloco }}</h2>
                <p class="text-sm text-muted">{{ 'clientes.primeiroContatoDica' | transloco }}</p>
              </div>
              <app-contact-fields [form]="contatoNovo" prefixo="novo-contato" />
            </div>

            <div class="actions">
              <button class="an-btn an-btn-md an-btn-primary" type="submit" data-tour="cliente-criar" [disabled]="enviando()">
                {{ (enviando() ? 'comum.salvando' : 'clientes.criar') | transloco }}
              </button>
              <a class="an-btn an-btn-md an-btn-ghost" routerLink="/clientes">{{ 'comum.cancelar' | transloco }}</a>
            </div>
          </form>
        }
      }
    </section>
  `,
})
export class ClientFormPage implements OnInit, TemAlteracoes {
  private readonly api = inject(ClientsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  /** Cadastro de cliente novo (sem `:id` na rota): é onde existe o passo a passo. */
  protected readonly novo = !this.route.snapshot.paramMap.get('id');
  protected readonly passosTour = PASSOS_TOUR;
  protected readonly passosEditar = computed(() => {
    const c = this.cliente();
    return PASSOS_TOUR_EDITAR.filter((p) => {
      if (p.alvo?.includes('cliente-solicitar')) {
        return !!c && !c.arquivado && c.contatos.length > 0;
      }
      return !p.alvo?.includes('cliente-arquivar') || (!!c && !c.arquivado);
    });
  });
  protected readonly nome = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(160)] });
  protected readonly formNovo = this.fb.group({ nome: this.nome });
  protected readonly contatoNovo = novoContatoForm(this.fb);
  protected readonly etiquetas = signal<string[]>([]);
  protected readonly sugestoes = signal<string[]>([]);
  protected readonly cliente = signal<Cliente | null>(null);
  protected readonly carregando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');
  protected readonly aviso = signal('');
  protected readonly adicionando = signal(false);
  protected readonly alvoRemocao = signal<Contato | null>(null);
  protected readonly mudandoPrincipal = signal(false);

  /** O que está gravado, para saber se algo mudou. */
  private readonly base = signal({ nome: '', etiquetas: [] as string[] });
  private readonly nomeDigitado = signal('');
  private encerrado = false;

  protected readonly alterado = computed(() => {
    const b = this.base();
    return this.nomeDigitado().trim() !== b.nome || this.etiquetas().join('\u0001') !== b.etiquetas.join('\u0001');
  });

  constructor() {
    this.nome.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => this.nomeDigitado.set(v));
  }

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
        this.aviso.set(this.i18n.translate(history.state?.comContato ? 'clientes.criadoComContato' : 'clientes.criado'));
      }
    }
    this.carregando.set(false);
  }

  temAlteracoes(): boolean {
    if (this.encerrado) {
      return false;
    }
    return this.cliente() ? this.alterado() : this.nomeDigitado().trim() !== '' || this.etiquetas().length > 0 || !contatoEmBranco(this.contatoNovo);
  }

  protected mudarEtiquetas(valor: string[]): void {
    this.etiquetas.set(valor);
  }

  // ---------------------------------------------------------------- cliente

  protected async criar(): Promise<void> {
    this.nome.markAsTouched();
    const comContato = !contatoEmBranco(this.contatoNovo);
    if (comContato) {
      this.contatoNovo.markAllAsTouched();
    }
    if (this.nome.invalid || (comContato && this.contatoNovo.invalid)) {
      setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
      return;
    }
    const corpo = { nome: this.nome.value.trim(), etiquetas: this.etiquetas(), contatos: comContato ? [{ ...contatoDoForm(this.contatoNovo), principal: true }] : [] };
    await this.executar(async () => {
      const criado = await this.api.create(corpo);
      this.encerrado = true;
      // A tela de edição é outra instância: o aviso de "criado" viaja no estado da navegação.
      await this.router.navigate(['/clientes', criado.id], { state: { criado: true, comContato } });
    });
  }

  protected async salvar(): Promise<void> {
    const atual = this.cliente();
    if (!atual) {
      return;
    }
    this.nome.markAsTouched();
    if (this.nome.invalid) {
      return;
    }
    await this.executar(async () => {
      this.adotar(await this.api.update(atual.id, { nome: this.nome.value.trim(), etiquetas: this.etiquetas() }));
      this.aviso.set(this.i18n.translate('clientes.salvo'));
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

  // ---------------------------------------------------------------- contatos

  /** Salvou um contato (novo ou editado): o cliente volta atualizado, na mesma ordem de antes para o cartão não pular. */
  protected contatoSalvo(cliente: Cliente, chaveAviso: string): void {
    this.aviso.set(this.i18n.translate(chaveAviso));
    this.erro.set('');
    this.cliente.set(this.mantendoAOrdem(cliente));
    if (chaveAviso === 'contatos.adicionado') {
      setTimeout(() => document.getElementById('adicionar-contato')?.focus());
    }
  }

  protected fecharAdicao(): void {
    this.adicionando.set(false);
    setTimeout(() => document.getElementById('adicionar-contato')?.focus());
  }

  /**
   * Escolher o principal num cartão desmarca o anterior na hora (só existe um): a tela muda antes da resposta e volta atrás se o
   * servidor recusar.
   */
  protected async tornarPrincipal(contato: Contato): Promise<void> {
    const antes = this.cliente();
    if (!antes || contato.principal || this.mudandoPrincipal()) {
      return;
    }
    this.erro.set('');
    this.aviso.set('');
    this.cliente.set({ ...antes, contatos: antes.contatos.map((c) => ({ ...c, principal: c.id === contato.id })) });
    this.mudandoPrincipal.set(true);
    try {
      const atualizado = await this.api.updateContact(antes.id, contato.id, entradaDoContato(contato, { principal: true }));
      this.cliente.set(this.mantendoAOrdem(atualizado));
      this.aviso.set(this.i18n.translate('contatos.principalAgora', { nome: contato.nome }));
    } catch (error) {
      this.cliente.set(antes);
      this.erro.set((error as ApiError).detail);
    } finally {
      this.mudandoPrincipal.set(false);
    }
  }

  protected async removerContato(contato: Contato): Promise<void> {
    const atual = this.cliente();
    if (!atual) {
      return;
    }
    await this.executar(async () => {
      this.cliente.set(this.mantendoAOrdem(await this.api.deleteContact(atual.id, contato.id)));
      this.alvoRemocao.set(null);
      this.aviso.set(this.i18n.translate('contatos.removido'));
    });
    this.alvoRemocao.set(null);
  }

  // ---------------------------------------------------------------- apoio

  private mantendoAOrdem(novo: Cliente): Cliente {
    const ordem = this.cliente()?.contatos.map((c) => c.id) ?? [];
    const posicao = (id: string) => (ordem.indexOf(id) === -1 ? Number.MAX_SAFE_INTEGER : ordem.indexOf(id));
    return { ...novo, contatos: [...novo.contatos].sort((a, b) => posicao(a.id) - posicao(b.id)) };
  }

  private adotar(cliente: Cliente): void {
    this.cliente.set(cliente);
    this.nome.setValue(cliente.nome);
    this.nome.markAsUntouched();
    this.nomeDigitado.set(cliente.nome);
    this.etiquetas.set(cliente.etiquetas);
    this.base.set({ nome: cliente.nome, etiquetas: [...cliente.etiquetas] });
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
