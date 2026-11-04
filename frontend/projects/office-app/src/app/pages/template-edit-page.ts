import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import {
  ItemBase,
  ItemModelo,
  Modelo,
  ModeloEntrada,
  ModeloResumo,
  PassoLembrete,
  TemplatesApi,
} from '../core/api';
import { TemAlteracoes } from '../core/unsaved.guard';
import { BackLink } from '../shared/back-link';
import { Combobox, OpcaoCombo } from '../shared/combobox';
import { ModelCombobox } from '../shared/model-combobox';
import { tempoRelativo } from '../shared/formato';
import { ClientPreviewDialog } from '../templates/client-preview-dialog';
import { ItemLibraryDialog } from '../templates/item-library-dialog';
import { ItemRow } from '../templates/item-row';
import {
  CATEGORIAS,
  ItemForm,
  MAX_ITENS,
  PRAZO_DA_CATEGORIA,
  Rascunho,
  apagarRascunho,
  entradaTemConteudo,
  filtrarCatalogo,
  guardarRascunho,
  itemDoCatalogo,
  itemDoForm,
  lerRascunho,
  normalizar,
  novoItemForm,
  passosDa,
} from '../templates/modelo-form';
import { PasteListDialog } from '../templates/paste-list-dialog';
import { RemindersEditor } from '../templates/reminders-editor';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

const NOVO = '__novo__';

/** Passo a passo da primeira fase do modelo novo: por onde começar. */
const PASSOS_TOUR_NOVO: PassoDoTour[] = [
  { alvo: '[data-tour="modelo-tipos"]', titulo: 'tour.modeloNovo.tipos.titulo', texto: 'tour.modeloNovo.tipos.texto' },
  { alvo: '[data-tour="modelo-copiar"]', titulo: 'tour.modeloNovo.copiar.titulo', texto: 'tour.modeloNovo.copiar.texto' },
  { alvo: '[data-tour="modelo-em-branco"]', titulo: 'tour.modeloNovo.emBranco.titulo', texto: 'tour.modeloNovo.emBranco.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/** Passo a passo de um modelo da biblioteca, que abre só para leitura. */
const PASSOS_TOUR_LEITURA: PassoDoTour[] = [
  { alvo: '[data-tour="modelo-usar"]', titulo: 'tour.modeloLeitura.usar.titulo', texto: 'tour.modeloLeitura.usar.texto' },
  { alvo: '[data-tour="modelo-lembretes"]', titulo: 'tour.modeloLeitura.lembretes.titulo', texto: 'tour.modeloLeitura.lembretes.texto' },
  { alvo: '[data-tour="modelo-itens-cab"]', titulo: 'tour.modeloLeitura.itens.titulo', texto: 'tour.modeloLeitura.itens.texto' },
  { alvo: '[data-tour="modelo-previa"]', titulo: 'tour.modeloLeitura.previa.titulo', texto: 'tour.modeloLeitura.previa.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/**
 * Passo a passo do editor (modelo novo depois de escolher por onde começar, ou modelo existente). Sem itens ainda, o passo dos itens
 * destaca o aviso de lista vazia.
 */
const PASSOS_TOUR_EDITOR: PassoDoTour[] = [
  { alvo: '[data-tour="modelo-basico"]', titulo: 'tour.modeloEditor.basico.titulo', texto: 'tour.modeloEditor.basico.texto' },
  { alvo: '[data-tour="modelo-lembretes"]', titulo: 'tour.modeloEditor.lembretes.titulo', texto: 'tour.modeloEditor.lembretes.texto' },
  { alvo: '[data-tour="modelo-adicao"]', titulo: 'tour.modeloEditor.adicao.titulo', texto: 'tour.modeloEditor.adicao.texto' },
  { alvo: '[data-tour="modelo-biblioteca"]', titulo: 'tour.modeloEditor.biblioteca.titulo', texto: 'tour.modeloEditor.biblioteca.texto' },
  { alvo: '[data-itens] .item-row, [data-tour="modelo-itens-vazio"]', titulo: 'tour.modeloEditor.itens.titulo', texto: 'tour.modeloEditor.itens.texto' },
  { alvo: '[data-tour="modelo-previa"]', titulo: 'tour.modeloEditor.previa.titulo', texto: 'tour.modeloEditor.previa.texto' },
  { alvo: '[data-tour="modelo-salvar"]', titulo: 'tour.modeloEditor.salvar.titulo', texto: 'tour.modeloEditor.salvar.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];
const ICONE_CATEGORIA: Record<string, string> = {
  IRPF: 'attach_money',
  FECHAMENTO_MENSAL: 'calendar_month',
  ADMISSAO: 'person_add',
  ABERTURA_EMPRESA: 'work',
  OUTRO: 'edit_note',
};

interface Sugerido {
  item: ItemBase;
  marcado: boolean;
}

/**
 * Cria (`/modelos/novo`) ou edita (`/modelos/:id`) um modelo. Começar é escolher o tipo de pedido (traz prazo, lembretes e uma lista
 * de documentos já marcada), copiar um modelo ou partir do zero. Os itens entram por uma linha de adição rápida, pela biblioteca
 * de itens ou colando uma lista, e ficam compactos (uma linha cada). Os modelos da biblioteca abrem só para leitura, com o botão
 * "Usar este modelo", que cria a cópia editável.
 */
@Component({
  selector: 'app-template-edit-page',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    Icon,
    BackLink,
    Combobox,
    ItemRow,
    RemindersEditor,
    ItemLibraryDialog,
    PasteListDialog,
    ClientPreviewDialog,
    ModelCombobox,
    TourAjuda,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(keydown.control.enter)': 'atalhoSalvar($event)',
    '(keydown.meta.enter)': 'atalhoSalvar($event)',
    // recarregar ou fechar a aba logo depois de mexer não perde o rascunho (o salvamento normal espera a pessoa parar de digitar)
    '(window:pagehide)': 'guardarRascunhoAgora()',
  },
  template: `
    <section class="page page--editor">
      <header class="page-header">
        <div class="page-header__text">
          <app-back-link to="/modelos" [label]="'modelos.voltar' | transloco" />
          <h1>{{ (modelo() ? (somenteLeitura() ? 'modelos.ver' : 'modelos.editar') : 'modelos.novo') | transloco }}</h1>
          @if (modelo()?.arquivado) {
            <span class="an-badge an-badge-dotted an-badge-neutral">{{ 'modelos.arquivado' | transloco }}</span>
          }
        </div>
        @if (somenteLeitura()) {
          <div class="actions">
            <button class="an-btn an-btn-md an-btn-primary" type="button" data-tour="modelo-usar" (click)="usar()">{{ 'modelos.usar' | transloco }}</button>
            <app-tour-ajuda tourId="modelo-leitura" [passos]="passosTourLeitura" />
          </div>
        } @else if (!carregando() && !erroCarga()) {
          <app-tour-ajuda [tourId]="iniciando() ? 'modelo-novo' : 'modelo-editor'" [passos]="iniciando() ? passosTourNovo : passosTourEditor" />
        }
      </header>

      @if (carregando()) {
        <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
      } @else {
        @if (aviso()) {
          <p class="an-alert an-alert-success" role="status">{{ aviso() }}</p>
        }
        @if (erroCarga()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erroCarga() }}</p>
        }
        @if (somenteLeitura()) {
          <p class="an-alert an-alert-warning">{{ 'modelos.somenteLeituraAviso' | transloco }}</p>
        }

        @if (!erroCarga()) {
          <form class="stack editor" [formGroup]="form" (ngSubmit)="salvar(false)" (keydown.enter)="bloquearEnter($event)" novalidate>
            @if (iniciando()) {
              @if (rascunho(); as r) {
                <div class="an-alert an-alert-info draft-banner" role="status" data-rascunho>
                  <span class="draft-banner__text">
                    {{ 'modelos.rascunho.achou' | transloco: { nome: r.entrada.nome || ('modelos.rascunho.semNome' | transloco), n: r.entrada.itens.length, quando: quando(r) } }}
                  </span>
                  <span class="actions">
                    <button type="button" class="an-btn an-btn-sm an-btn-primary" (click)="continuarRascunho()">{{ 'modelos.rascunho.continuar' | transloco }}</button>
                    <button type="button" class="an-btn an-btn-sm an-btn-secondary" (click)="descartarRascunho()">{{ 'modelos.rascunho.descartar' | transloco }}</button>
                  </span>
                </div>
              }

              <div class="an-card stack chooser" data-comecar>
                <div>
                  <h2>{{ 'modelos.comecar.titulo' | transloco }}</h2>
                  <p class="text-muted text-sm">{{ 'modelos.comecar.dica' | transloco }}</p>
                </div>
                <div class="chooser__tiles" data-tour="modelo-tipos" role="group" [attr.aria-label]="'modelos.comecar.titulo' | transloco">
                  @for (c of categorias; track c) {
                    <button
                      type="button"
                      class="chooser__tile"
                      [class.chooser__tile--on]="categoriaEscolhida() === c"
                      [attr.aria-pressed]="categoriaEscolhida() === c"
                      [attr.data-categoria]="c"
                      (click)="escolherCategoria(c)"
                    >
                      <app-icon [name]="icones[c]" [size]="22" />
                      <span>{{ 'modelos.categorias.' + c | transloco }}</span>
                    </button>
                  }
                </div>

                @if (categoriaEscolhida() && categoriaEscolhida() !== 'OUTRO') {
                  <div class="stack chooser__suggested" data-sugeridos>
                    @if (carregandoSugeridos()) {
                      <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
                    } @else {
                      <div class="chooser__suggested-head">
                        <strong>{{ 'modelos.comecar.sugeridos' | transloco }}</strong>
                        <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="alternarTodosSugeridos()">
                          {{ (todosMarcados() ? 'modelos.comecar.desmarcarTodos' : 'modelos.comecar.marcarTodos') | transloco }}
                        </button>
                      </div>
                      <ul class="chooser__list" role="list">
                        @for (s of sugeridos(); track s.item.id) {
                          <li>
                            <label class="check--inline">
                              <input type="checkbox" [checked]="s.marcado" (change)="marcarSugerido(s, $any($event.target).checked)" />
                              {{ s.item.titulo }}
                            </label>
                          </li>
                        }
                      </ul>
                    }
                  </div>
                }

                @if (categoriaEscolhida()) {
                  <div class="actions">
                    <button type="button" class="an-btn an-btn-md an-btn-primary" id="usar-sugeridos" [disabled]="carregandoSugeridos()" (click)="usarSugeridos()">
                      {{ (categoriaEscolhida() === 'OUTRO' || totalMarcados() === 0 ? 'modelos.comecar.continuar' : 'modelos.comecar.usar') | transloco: { n: totalMarcados() } }}
                    </button>
                    @if (categoriaEscolhida() !== 'OUTRO') {
                      <button type="button" class="an-btn an-btn-md an-btn-secondary" (click)="usarSugeridosEAbrirBiblioteca()">
                        {{ 'modelos.comecar.maisDaBiblioteca' | transloco }}
                      </button>
                    }
                  </div>
                }

                <hr class="chooser__sep" />
                <div class="an-field" data-tour="modelo-copiar">
                  <label class="an-field-label" for="copiar-de">{{ 'modelos.comecar.copiarTitulo' | transloco }}</label>
                  <div class="chooser__copy">
                    <div class="chooser__copy-field">
                      <app-model-combobox
                        inputId="copiar-de"
                        [rotuloAria]="'modelos.comecar.copiarTitulo' | transloco"
                        [placeholder]="'modelos.comecar.copiarEscolha' | transloco"
                        [proprios]="meusModelos()"
                        [biblioteca]="modelosProntos()"
                        [selecionadoId]="copiarId()"
                        (escolher)="copiarId.set($event)"
                        (limpar)="copiarId.set('')"
                      />
                    </div>
                    <button type="button" class="an-btn an-btn-md an-btn-secondary" id="copiar-modelo" [disabled]="!copiarId() || enviando()" (click)="copiar()">
                      <app-icon name="content_copy" [size]="16" />{{ 'modelos.comecar.copiar' | transloco }}
                    </button>
                  </div>
                </div>
                @if (erro()) {
                  <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
                }
                <div>
                  <button type="button" class="an-btn an-btn-sm an-btn-ghost" id="em-branco" data-tour="modelo-em-branco" (click)="comecarEmBranco()">{{ 'modelos.comecar.emBranco' | transloco }}</button>
                </div>
              </div>
            } @else {
              <fieldset class="an-card stack editor__basics" data-tour="modelo-basico" [disabled]="somenteLeitura()">
                <div class="basics-grid">
                  <div class="an-field" [class.an-field-error]="form.controls.nome.invalid && form.controls.nome.touched">
                    <label class="an-field-label" for="nome">{{ 'modelos.nome' | transloco }}</label>
                    <input id="nome" class="an-input" type="text" formControlName="nome" autocomplete="off" maxlength="120" [placeholder]="'modelos.nomePlaceholder' | transloco" />
                    @if (form.controls.nome.invalid && form.controls.nome.touched) {
                      <span class="an-field-hint an-field-hint-error">{{ 'modelos.nomeObrigatorio' | transloco }}</span>
                    }
                  </div>
                  <div class="an-field">
                    <label class="an-field-label" for="categoria">{{ 'modelos.categoria' | transloco }}</label>
                    <select id="categoria" class="an-input" formControlName="categoria">
                      @for (c of categorias; track c) {
                        <option [value]="c">{{ 'modelos.categorias.' + c | transloco }}</option>
                      }
                    </select>
                  </div>
                  <div class="an-field" [class.an-field-error]="form.controls.prazoPadraoDias.invalid">
                    <label class="an-field-label" for="prazo">{{ 'modelos.prazoPadrao' | transloco }}</label>
                    <input id="prazo" class="an-input" type="number" min="1" max="90" formControlName="prazoPadraoDias" [attr.aria-describedby]="'prazo-dica'" />
                  </div>
                </div>
                <p class="an-field-hint" [class.an-field-hint-error]="form.controls.prazoPadraoDias.invalid" id="prazo-dica">
                  {{ (form.controls.prazoPadraoDias.invalid ? 'modelos.prazoInvalido' : 'modelos.prazoPadraoDica') | transloco }}
                </p>
                @if (mostrarDescricao() || form.controls.descricao.value) {
                  <div class="an-field">
                    <label class="an-field-label" for="descricao">{{ 'modelos.descricao' | transloco }}</label>
                    <textarea id="descricao" class="an-input" formControlName="descricao" rows="2"></textarea>
                  </div>
                } @else if (!somenteLeitura()) {
                  <div>
                    <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="mostrarDescricao.set(true)">
                      <app-icon name="add" [size]="16" />{{ 'modelos.adicionarDescricao' | transloco }}
                    </button>
                  </div>
                }
                <label class="check--inline">
                  <input type="checkbox" formControlName="revisadoPorContador" /> {{ 'modelos.revisadoPorContador' | transloco }}
                </label>
              </fieldset>

              <section class="an-card stack" data-tour="modelo-lembretes" aria-labelledby="titulo-lembretes">
                <div>
                  <h2 id="titulo-lembretes">{{ 'modelos.lembretes' | transloco }}</h2>
                  <p class="text-muted text-sm">{{ 'modelos.lembretesIntro' | transloco }}</p>
                </div>
                <app-reminders-editor
                  [passos]="lembretes()"
                  [prazoDias]="prazoDias()"
                  [somenteLeitura]="somenteLeitura()"
                  (passosChange)="mudarLembretes($event)"
                />
              </section>

              <section class="an-card stack" aria-labelledby="titulo-itens">
                <div class="items-head" data-tour="modelo-itens-cab">
                  <h2 id="titulo-itens">{{ 'modelos.itens' | transloco }} <span class="an-badge an-badge-neutral" data-total-itens>{{ itens.length }}</span></h2>
                  @if (!somenteLeitura()) {
                    <span class="actions" data-tour="modelo-biblioteca">
                      <button type="button" class="an-btn an-btn-sm an-btn-secondary" id="abrir-biblioteca" (click)="bibliotecaAberta.set(true)">
                        <app-icon name="library_add" [size]="16" />{{ 'modelos.abrirBiblioteca' | transloco }}
                      </button>
                      <button type="button" class="an-btn an-btn-sm an-btn-secondary" id="abrir-colar" (click)="colarAberto.set(true)">
                        <app-icon name="content_paste" [size]="16" />{{ 'modelos.colarLista' | transloco }}
                      </button>
                    </span>
                  }
                </div>

                @if (!somenteLeitura()) {
                  <div class="quick-add" data-tour="modelo-adicao">
                    <label class="an-field-label" for="adicao-rapida">{{ 'modelos.adicao.rotulo' | transloco }}</label>
                    <app-combobox
                      inputId="adicao-rapida"
                      [rotuloAria]="'modelos.adicao.rotulo' | transloco"
                      [placeholder]="'modelos.adicao.placeholder' | transloco"
                      [vazio]="'modelos.adicao.vazio' | transloco"
                      [opcoes]="opcoesRapidas()"
                      (buscar)="buscaRapida.set($event)"
                      (escolher)="adicionarRapido($event)"
                    />
                    <p class="text-sm text-muted quick-add__note" aria-live="polite" data-anuncio>{{ anuncio() }}</p>
                  </div>
                }

                @if (selecionados().size > 0) {
                  <div class="bulk-bar" role="region" [attr.aria-label]="'modelos.marcadosRegiao' | transloco">
                    <strong>{{ 'modelos.marcados' | transloco: { n: selecionados().size } }}</strong>
                    <button type="button" class="an-btn an-btn-sm an-btn-secondary" (click)="definirObrigatorio(true)">{{ 'modelos.tornarObrigatorios' | transloco }}</button>
                    <button type="button" class="an-btn an-btn-sm an-btn-secondary" (click)="definirObrigatorio(false)">{{ 'modelos.tornarOpcionais' | transloco }}</button>
                    <button type="button" class="an-btn an-btn-sm an-btn-danger" (click)="removerMarcados()">{{ 'modelos.removerMarcados' | transloco }}</button>
                    <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="selecionados.set(vazioSet)">{{ 'modelos.limparMarcacao' | transloco }}</button>
                  </div>
                }

                @if (itens.length > 0) {
                  @if (!somenteLeitura() && itens.length > 1) {
                    <label class="check--inline select-all">
                      <input type="checkbox" [checked]="selecionados().size === itens.length" (change)="marcarTodos($any($event.target).checked)" />
                      {{ 'modelos.marcarTodos' | transloco }}
                    </label>
                  }
                  <div class="item-rows" formArrayName="itens" data-itens>
                    @for (item of itens.controls; track item; let i = $index) {
                      <app-item-row
                        [form]="item"
                        [indice]="i"
                        [total]="itens.length"
                        [somenteLeitura]="somenteLeitura()"
                        [selecionado]="selecionados().has(item)"
                        (selecionar)="marcar(item, $event)"
                        (duplicar)="duplicarItem(i)"
                        (subir)="mover(i, -1)"
                        (descer)="mover(i, 1)"
                        (guardar)="guardarItem(i)"
                        (remover)="removerItem(i)"
                        (trocou)="moverPara($event, i)"
                      />
                    }
                  </div>
                } @else {
                  <p class="text-muted empty-items" data-tour="modelo-itens-vazio" [class.empty-items--error]="itensVazioComErro()">{{ 'modelos.nenhumItem' | transloco }}</p>
                }
              </section>

              @if (!somenteLeitura()) {
                <div class="savebar" role="region" [attr.aria-label]="'modelos.barra.regiao' | transloco">
                  @if (erro()) {
                    <p class="an-alert an-alert-danger savebar__error" role="alert" data-erro-salvar>{{ erro() }}</p>
                  }
                  <div class="savebar__row">
                    <span class="savebar__status text-sm" [class.savebar__status--dirty]="alterado()" aria-live="polite">
                      {{ (alterado() ? 'modelos.barra.alterado' : (modelo() ? 'modelos.barra.salvo' : 'modelos.barra.novo')) | transloco }}
                    </span>
                    <span class="actions savebar__actions" data-tour="modelo-salvar">
                      @if (modelo(); as m) {
                        @if (m.arquivado) {
                          <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="enviando()" (click)="restaurar()">{{ 'comum.restaurar' | transloco }}</button>
                        } @else {
                          <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="enviando()" (click)="arquivar()">{{ 'comum.arquivar' | transloco }}</button>
                        }
                      }
                      <button class="an-btn an-btn-md an-btn-secondary" type="button" id="ver-como-cliente" data-tour="modelo-previa" [disabled]="itens.length === 0" (click)="abrirPrevia()"
                              [attr.aria-label]="'modelos.barra.comoOClienteVe' | transloco" [attr.title]="'modelos.barra.comoOClienteVe' | transloco">
                        <app-icon name="visibility" [size]="16" /><span class="hide-m">{{ 'modelos.barra.comoOClienteVe' | transloco }}</span>
                      </button>
                      <button class="an-btn an-btn-md an-btn-secondary" type="submit" id="salvar-modelo" [disabled]="enviando()" [attr.title]="'modelos.barra.atalho' | transloco">
                        {{ (enviando() ? 'comum.salvando' : 'comum.salvar') | transloco }}
                      </button>
                      @if (!modelo()?.arquivado) {
                        <button class="an-btn an-btn-md an-btn-primary" type="button" id="salvar-e-pedir" [disabled]="enviando()" (click)="salvar(true)">
                          <app-icon name="send" [size]="16" />{{ 'modelos.barra.salvarEPedir' | transloco }}
                        </button>
                      }
                    </span>
                  </div>
                </div>
              } @else {
                <div class="actions">
                  <button class="an-btn an-btn-md an-btn-secondary" type="button" id="ver-como-cliente" data-tour="modelo-previa" (click)="abrirPrevia()">
                    <app-icon name="visibility" [size]="16" />{{ 'modelos.barra.comoOClienteVe' | transloco }}
                  </button>
                </div>
              }
            }
          </form>
        }
      }

      @if (bibliotecaAberta()) {
        <app-item-library-dialog
          [catalogo]="catalogo()"
          [titulosNoModelo]="titulosNoModelo()"
          [categoriaInicial]="form.controls.categoria.value"
          (adicionar)="adicionarDaBiblioteca($event)"
          (apagarProprio)="apagarProprio($event)"
          (closed)="bibliotecaAberta.set(false)"
        />
      }
      @if (colarAberto()) {
        <app-paste-list-dialog (adicionar)="adicionarDaLista($event)" (closed)="colarAberto.set(false)" />
      }
      @if (previaAberta()) {
        <app-client-preview-dialog [itens]="itensParaPrevia()" (closed)="previaAberta.set(false)" />
      }
    </section>
  `,
})
export class TemplateEditPage implements OnInit, TemAlteracoes {
  private readonly api = inject(TemplatesApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly passosTourNovo = PASSOS_TOUR_NOVO;
  protected readonly passosTourEditor = PASSOS_TOUR_EDITOR;
  protected readonly passosTourLeitura = PASSOS_TOUR_LEITURA;
  protected readonly categorias = CATEGORIAS;
  protected readonly icones = ICONE_CATEGORIA;
  protected readonly vazioSet: ReadonlySet<ItemForm> = new Set();
  protected readonly form = this.fb.group({
    nome: ['', [Validators.required, Validators.maxLength(120)]],
    descricao: [''],
    categoria: ['OUTRO'],
    prazoPadraoDias: [PRAZO_DA_CATEGORIA['OUTRO'], [Validators.required, Validators.min(1), Validators.max(90)]],
    revisadoPorContador: [false],
    itens: this.fb.array<ItemForm>([]),
  });
  protected readonly lembretes = signal<PassoLembrete[]>(passosDa('PADRAO'));
  protected readonly modelo = signal<Modelo | null>(null);
  protected readonly carregando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');
  protected readonly erroCarga = signal('');
  protected readonly aviso = signal('');
  protected readonly somenteLeitura = computed(() => this.modelo()?.somenteLeitura ?? false);

  // começar
  protected readonly iniciando = signal(false);
  protected readonly categoriaEscolhida = signal<string | null>(null);
  protected readonly sugeridos = signal<Sugerido[]>([]);
  protected readonly carregandoSugeridos = signal(false);
  protected readonly modelosProntos = signal<ModeloResumo[]>([]);
  protected readonly meusModelos = signal<ModeloResumo[]>([]);
  protected readonly copiarId = signal('');
  protected readonly rascunho = signal<Rascunho | null>(null);
  protected readonly totalMarcados = computed(() => this.sugeridos().filter((s) => s.marcado).length);
  protected readonly todosMarcados = computed(() => this.sugeridos().length > 0 && this.totalMarcados() === this.sugeridos().length);

  // edição
  protected readonly mostrarDescricao = signal(false);
  protected readonly catalogo = signal<ItemBase[]>([]);
  protected readonly buscaRapida = signal('');
  protected readonly anuncio = signal('');
  protected readonly selecionados = signal<ReadonlySet<ItemForm>>(this.vazioSet);
  protected readonly bibliotecaAberta = signal(false);
  protected readonly colarAberto = signal(false);
  protected readonly previaAberta = signal(false);
  protected readonly itensParaPrevia = signal<ItemModelo[]>([]);
  protected readonly itensVazioComErro = signal(false);

  private readonly versao = signal(0);
  private base = '';
  private timerRascunho: ReturnType<typeof setTimeout> | undefined;

  protected readonly prazoDias = computed(() => {
    this.versao();
    const prazo = Number(this.form.controls.prazoPadraoDias.value);
    return prazo >= 1 && prazo <= 90 ? prazo : PRAZO_DA_CATEGORIA['OUTRO'];
  });

  protected readonly alterado = computed(() => {
    this.versao();
    return !this.carregando() && !this.iniciando() && !this.somenteLeitura() && JSON.stringify(this.entrada()) !== this.base;
  });

  protected readonly opcoesRapidas = computed<OpcaoCombo[]>(() => {
    const busca = this.buscaRapida().trim();
    if (!busca) {
      return [];
    }
    this.versao();
    const existentes = new Set(this.titulosNoModelo().map(normalizar));
    const sugestoes = filtrarCatalogo(this.catalogo(), busca)
      .filter((i) => !existentes.has(normalizar(i.titulo)))
      .slice(0, 6)
      .map((i) => ({
        id: i.id,
        rotulo: i.titulo,
        apoio: this.i18n.translate(`modelos.tipos.${i.tipo}`) + (i.origem === 'BASE' ? '' : ' · ' + this.i18n.translate(`modelos.biblioteca2.${i.origem === 'PROPRIO' ? 'meu' : 'usado'}`)),
      }));
    return [...sugestoes, { id: NOVO, rotulo: this.i18n.translate('modelos.adicao.novo', { titulo: busca }), apoio: null }];
  });

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.versao.update((v) => v + 1));
    // Guarda o rascunho no navegador enquanto a pessoa monta um modelo novo (um pouco depois da última alteração).
    effect(() => {
      this.versao();
      const novoComConteudo = !this.modelo() && !this.carregando() && !this.iniciando() && this.alterado();
      clearTimeout(this.timerRascunho);
      if (novoComConteudo) {
        this.timerRascunho = setTimeout(() => this.guardarRascunhoAgora(), 600);
      }
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.timerRascunho));
  }

  /** Só guarda modelo novo com alguma alteração e algum conteúdo (nome ou itens). */
  protected guardarRascunhoAgora(): void {
    if (this.modelo() || this.carregando() || this.iniciando() || !this.alterado()) {
      return;
    }
    const entrada = this.entrada();
    if (entradaTemConteudo(entrada)) {
      guardarRascunho(entrada);
    }
  }

  protected get itens(): FormArray<ItemForm> {
    return this.form.controls.itens;
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      try {
        const modelo = await this.api.get(id);
        this.adotar(modelo);
        if (!modelo.somenteLeitura) {
          void this.carregarCatalogo(modelo.categoria);
        }
        if (history.state?.copiado) {
          this.aviso.set(this.i18n.translate('modelos.copiado'));
        } else if (history.state?.criado) {
          this.aviso.set(this.i18n.translate('modelos.criado'));
        }
      } catch (error) {
        this.erroCarga.set((error as ApiError).detail);
      }
    } else {
      this.iniciando.set(true);
      this.base = JSON.stringify(this.entrada());
      const salvo = lerRascunho();
      this.rascunho.set(salvo && entradaTemConteudo(salvo.entrada) ? salvo : null);
      void this.carregarCatalogo('OUTRO');
      void this.carregarModelosParaCopiar();
    }
    this.carregando.set(false);
  }

  temAlteracoes(): boolean {
    return this.alterado();
  }

  // ---------------------------------------------------------------- começar

  private async carregarCatalogo(categoria: string): Promise<void> {
    try {
      this.catalogo.set(await this.api.itemsBase({ categoria }));
    } catch {
      // a adição rápida e a biblioteca ficam sem sugestões; digitar o item continua funcionando
    }
  }

  private async carregarModelosParaCopiar(): Promise<void> {
    try {
      const [prontos, meus] = await Promise.all([this.api.library(), this.api.list(false)]);
      this.modelosProntos.set(prontos);
      this.meusModelos.set(meus.filter((m) => !m.somenteLeitura));
    } catch {
      // sem a lista, "copiar um modelo" só não oferece nada
    }
  }

  protected async escolherCategoria(categoria: string): Promise<void> {
    this.erro.set('');
    this.categoriaEscolhida.set(categoria);
    this.form.patchValue({ categoria, prazoPadraoDias: PRAZO_DA_CATEGORIA[categoria] ?? 5 });
    if (categoria === 'OUTRO') {
      this.sugeridos.set([]);
      return;
    }
    this.carregandoSugeridos.set(true);
    try {
      const lista = await this.api.itemsBase({ categoria, sugeridos: true });
      this.sugeridos.set(lista.map((item) => ({ item, marcado: true })));
    } catch (error) {
      this.sugeridos.set([]);
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregandoSugeridos.set(false);
    }
    void this.carregarCatalogo(categoria);
  }

  protected marcarSugerido(sugerido: Sugerido, marcado: boolean): void {
    this.sugeridos.update((lista) => lista.map((s) => (s === sugerido ? { ...s, marcado } : s)));
  }

  protected alternarTodosSugeridos(): void {
    const marcar = !this.todosMarcados();
    this.sugeridos.update((lista) => lista.map((s) => ({ ...s, marcado: marcar })));
  }

  protected usarSugeridos(): void {
    this.sugeridos()
      .filter((s) => s.marcado)
      .forEach((s) => this.itens.push(novoItemForm(this.fb, itemDoCatalogo(s.item))));
    this.lembretes.set(passosDa('PADRAO'));
    this.terminarDeComecar();
  }

  protected usarSugeridosEAbrirBiblioteca(): void {
    this.usarSugeridos();
    this.bibliotecaAberta.set(true);
  }

  protected comecarEmBranco(): void {
    this.terminarDeComecar();
  }

  protected async copiar(): Promise<void> {
    const id = this.copiarId();
    if (!id) {
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      const origem = await this.api.get(id);
      this.aplicarModelo(origem, origem.somenteLeitura ? origem.nome : this.i18n.translate('modelos.comecar.copiaDe', { nome: origem.nome }), true);
      this.terminarDeComecar();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }

  protected continuarRascunho(): void {
    const r = this.rascunho();
    if (r) {
      this.aplicarEntrada(r.entrada);
      this.rascunho.set(null);
      this.terminarDeComecar();
    }
  }

  protected descartarRascunho(): void {
    apagarRascunho();
    this.rascunho.set(null);
  }

  protected quando(r: Rascunho): string {
    return tempoRelativo(r.salvoEm);
  }

  private terminarDeComecar(): void {
    this.iniciando.set(false);
    this.versao.update((v) => v + 1);
    this.mostrarDescricao.set(!!this.form.controls.descricao.value);
    setTimeout(() => document.getElementById(this.form.controls.nome.value ? 'adicao-rapida' : 'nome')?.focus());
  }

  // ---------------------------------------------------------------- itens

  protected titulosNoModelo(): string[] {
    return this.itens.controls.map((c) => c.controls.titulo.value);
  }

  protected adicionarItens(novos: ItemModelo[]): number {
    const existentes = new Set(this.titulosNoModelo().map(normalizar));
    let adicionados = 0;
    for (const item of novos) {
      if (this.itens.length >= MAX_ITENS) {
        this.anuncio.set(this.i18n.translate('modelos.adicao.limite', { n: MAX_ITENS }));
        break;
      }
      if (!existentes.has(normalizar(item.titulo))) {
        existentes.add(normalizar(item.titulo));
        this.itens.push(novoItemForm(this.fb, item));
        adicionados++;
      }
    }
    if (adicionados > 0) {
      this.itensVazioComErro.set(false);
    }
    return adicionados;
  }

  protected adicionarRapido(id: string): void {
    const busca = this.buscaRapida().trim();
    this.buscaRapida.set('');
    const escolhido = id === NOVO ? null : this.catalogo().find((i) => i.id === id);
    const titulo = escolhido ? escolhido.titulo : busca;
    const item: ItemModelo = escolhido
      ? itemDoCatalogo(escolhido)
      : { titulo: busca.slice(0, 200), instrucao: null, porQue: null, exemplo: null, opcoesNaoSeAplica: [], tipo: 'ARQUIVO', obrigatorio: true, sensivel: false, pedeArquivoSeSim: false };
    if (!titulo) {
      return;
    }
    if (this.adicionarItens([item]) > 0) {
      this.anuncio.set(this.i18n.translate('modelos.adicao.adicionado', { titulo, n: this.itens.length }));
    } else if (this.itens.length < MAX_ITENS) {
      this.anuncio.set(this.i18n.translate('modelos.adicao.jaTem', { titulo }));
    }
  }

  protected adicionarDaBiblioteca(escolhidos: ItemBase[]): void {
    const adicionados = this.adicionarItens(escolhidos.map(itemDoCatalogo));
    this.bibliotecaAberta.set(false);
    this.anuncio.set(this.i18n.translate('modelos.adicao.adicionadosN', { n: adicionados, total: this.itens.length }));
  }

  protected adicionarDaLista(itens: ItemModelo[]): void {
    const adicionados = this.adicionarItens(itens);
    this.colarAberto.set(false);
    this.anuncio.set(this.i18n.translate('modelos.adicao.adicionadosN', { n: adicionados, total: this.itens.length }));
  }

  protected async apagarProprio(id: string): Promise<void> {
    try {
      await this.api.deleteOwnItem(id);
      await this.carregarCatalogo(this.form.controls.categoria.value);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected async guardarItem(index: number): Promise<void> {
    const item = this.itens.at(index);
    if (!item || item.controls.titulo.invalid) {
      return;
    }
    try {
      await this.api.saveOwnItem(itemDoForm(item));
      this.aviso.set(this.i18n.translate('modelos.itemGuardado'));
      void this.carregarCatalogo(this.form.controls.categoria.value);
    } catch (error) {
      this.aviso.set('');
      this.erro.set((error as ApiError).detail);
    }
  }

  protected duplicarItem(index: number): void {
    const original = itemDoForm(this.itens.at(index));
    const copia = novoItemForm(this.fb, { ...original, titulo: this.i18n.translate('modelos.comecar.copiaDe', { nome: original.titulo }).slice(0, 200) });
    this.itens.insert(index + 1, copia);
  }

  protected removerItem(index: number): void {
    const item = this.itens.at(index);
    this.itens.removeAt(index);
    this.desmarcar([item]);
  }

  protected mover(index: number, delta: number): void {
    const destino = index + delta;
    if (destino >= 0 && destino < this.itens.length) {
      this.moverPara(index, destino);
    }
  }

  protected moverPara(origem: number, destino: number): void {
    if (origem === destino || origem < 0 || origem >= this.itens.length) {
      return;
    }
    const controle = this.itens.at(origem);
    this.itens.removeAt(origem);
    this.itens.insert(destino, controle);
  }

  protected marcar(item: ItemForm, marcado: boolean): void {
    const novo = new Set(this.selecionados());
    if (marcado) {
      novo.add(item);
    } else {
      novo.delete(item);
    }
    this.selecionados.set(novo);
  }

  protected marcarTodos(marcado: boolean): void {
    this.selecionados.set(marcado ? new Set(this.itens.controls) : this.vazioSet);
  }

  private desmarcar(itens: ItemForm[]): void {
    const novo = new Set(this.selecionados());
    itens.forEach((i) => novo.delete(i));
    this.selecionados.set(novo);
  }

  protected definirObrigatorio(obrigatorio: boolean): void {
    this.selecionados().forEach((i) => i.controls.obrigatorio.setValue(obrigatorio));
  }

  protected removerMarcados(): void {
    const alvo = [...this.selecionados()];
    if (alvo.length > 1 && !confirm(this.i18n.translate('modelos.confirmarRemover', { n: alvo.length }))) {
      return;
    }
    alvo.forEach((item) => {
      const i = this.itens.controls.indexOf(item);
      if (i >= 0) {
        this.itens.removeAt(i);
      }
    });
    this.selecionados.set(this.vazioSet);
  }

  protected abrirPrevia(): void {
    this.itensParaPrevia.set(this.itens.controls.map(itemDoForm));
    this.previaAberta.set(true);
  }

  protected mudarLembretes(passos: PassoLembrete[]): void {
    this.lembretes.set(passos);
    this.versao.update((v) => v + 1);
  }

  // ---------------------------------------------------------------- salvar

  /** Enter num campo de texto não salva o modelo (só os botões e Ctrl+Enter salvam). */
  protected bloquearEnter(evento: Event): void {
    const alvo = evento.target as HTMLElement;
    if (alvo.tagName === 'INPUT' && (alvo as HTMLInputElement).type !== 'checkbox') {
      evento.preventDefault();
    }
  }

  protected atalhoSalvar(evento: Event): void {
    if (!this.somenteLeitura() && !this.iniciando() && !this.enviando() && !this.carregando() && !this.erroCarga()) {
      evento.preventDefault();
      void this.salvar(false);
    }
  }

  private entrada(): ModeloEntrada {
    const v = this.form.getRawValue();
    return {
      nome: v.nome.trim(),
      descricao: v.descricao.trim() || null,
      categoria: v.categoria,
      prazoPadraoDias: Number(v.prazoPadraoDias),
      revisadoPorContador: v.revisadoPorContador,
      sequenciaLembretes: this.lembretes().map((l) => ({ ref: l.ref, dias: Number(l.dias), alertaContador: l.alertaContador })),
      itens: this.itens.controls.map(itemDoForm),
    };
  }

  protected async salvar(pedirAgora: boolean): Promise<void> {
    if (this.somenteLeitura() || this.enviando()) {
      return;
    }
    this.itens.controls.forEach((c) => c.markAllAsTouched());
    this.form.markAllAsTouched();
    if (this.form.invalid || this.itens.length === 0) {
      this.erro.set(this.i18n.translate(this.itens.length === 0 ? 'modelos.semItens' : 'modelos.revise'));
      this.itensVazioComErro.set(this.itens.length === 0);
      this.focarPrimeiroErro();
      return;
    }
    const body = this.entrada();
    await this.executar(async () => {
      const atual = this.modelo();
      const salvo = atual ? await this.api.update(atual.id, body) : await this.api.create(body);
      apagarRascunho();
      this.marcarBase();
      if (pedirAgora) {
        await this.router.navigate(['/solicitacoes/nova'], { queryParams: { modelo: salvo.id } });
      } else if (atual) {
        this.adotar(salvo);
        this.aviso.set(this.i18n.translate('modelos.salvo'));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        await this.router.navigate(['/modelos', salvo.id], { state: { criado: true } });
      }
    });
  }

  /** Rola até o primeiro campo com problema e põe o foco nele. */
  private focarPrimeiroErro(): void {
    let alvo = 'nome';
    if (this.form.controls.nome.valid) {
      alvo = this.form.controls.prazoPadraoDias.invalid ? 'prazo' : '';
    }
    if (!alvo) {
      const i = this.itens.controls.findIndex((c) => c.invalid);
      alvo = i >= 0 ? `item-titulo-${i}` : 'adicao-rapida';
    }
    setTimeout(() => {
      const elemento = document.getElementById(alvo);
      elemento?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      elemento?.focus({ preventScroll: true });
    });
  }

  protected async usar(): Promise<void> {
    const atual = this.modelo();
    if (atual) {
      await this.executar(async () => {
        const copia = await this.api.duplicate(atual.id);
        await this.router.navigate(['/modelos', copia.id], { state: { copiado: true } });
      });
    }
  }

  protected async arquivar(): Promise<void> {
    const atual = this.modelo();
    if (atual) {
      await this.executar(async () => this.adotar(await this.api.archive(atual.id)));
    }
  }

  protected async restaurar(): Promise<void> {
    const atual = this.modelo();
    if (atual) {
      await this.executar(async () => this.adotar(await this.api.restore(atual.id)));
    }
  }

  // ---------------------------------------------------------------- carregar no formulário

  private adotar(modelo: Modelo): void {
    this.modelo.set(modelo);
    this.aplicarModelo(modelo, modelo.nome, false);
    this.mostrarDescricao.set(!!modelo.descricao);
    if (modelo.somenteLeitura) {
      this.form.disable({ emitEvent: false });
    }
    this.marcarBase();
  }

  /** O que está na tela passa a ser o "salvo": dali em diante só conta como alteração o que mudar. */
  private marcarBase(): void {
    this.base = JSON.stringify(this.entrada());
    this.versao.update((v) => v + 1);
  }

  /** Preenche o formulário com um modelo (para abrir, copiar ou partir de um existente). */
  private aplicarModelo(modelo: Modelo, nome: string, copia: boolean): void {
    this.aplicarEntrada({
      nome,
      descricao: modelo.descricao,
      categoria: modelo.categoria,
      prazoPadraoDias: modelo.prazoPadraoDias,
      revisadoPorContador: copia ? false : modelo.revisadoPorContador,
      sequenciaLembretes: modelo.sequenciaLembretes,
      itens: modelo.itens,
    });
  }

  private aplicarEntrada(entrada: ModeloEntrada): void {
    this.form.patchValue({
      nome: entrada.nome,
      descricao: entrada.descricao ?? '',
      categoria: entrada.categoria,
      prazoPadraoDias: entrada.prazoPadraoDias,
      revisadoPorContador: entrada.revisadoPorContador,
    });
    this.lembretes.set(entrada.sequenciaLembretes.map((p) => ({ ...p })));
    this.itens.clear();
    entrada.itens.forEach((item) => this.itens.push(novoItemForm(this.fb, item)));
    this.selecionados.set(this.vazioSet);
    this.mostrarDescricao.set(!!entrada.descricao);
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
