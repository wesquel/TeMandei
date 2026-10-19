import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, effect, inject, input, output, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ChipsInput } from '../shared/chips-input';
import { ItemForm, MAX_OPCOES, TIPOS } from './modelo-form';

const SUGESTOES_OPCOES = ['modelos.opcaoSugestao1', 'modelos.opcaoSugestao2', 'modelos.opcaoSugestao3'];

/**
 * Um item do modelo numa linha só: arrastar, marcar, título, tipo, obrigatório e o menu "⋯". Instrução, "por que pedimos",
 * exemplo, dado sensível e "não se aplica" ficam em "Mais opções", para a lista caber na tela mesmo com 30 itens.
 */
@Component({
  selector: 'app-item-row',
  imports: [ReactiveFormsModule, Icon, TranslocoPipe, ChipsInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'fecharMenuSeFora($event)' },
  template: `
    <div
      class="item-row"
      [formGroup]="form()"
      [class.item-row--open]="expandido()"
      [class.item-row--over]="soltando()"
      [attr.draggable]="arrastavel() ? 'true' : null"
      (dragstart)="iniciouArrasto($event)"
      (dragend)="arrastavel.set(false)"
      (dragover)="passouPorCima($event)"
      (dragleave)="soltando.set(false)"
      (drop)="soltou($event)"
    >
      <div class="item-row__main">
        @if (!somenteLeitura()) {
          <input
            class="item-row__pick"
            type="checkbox"
            [checked]="selecionado()"
            [attr.aria-label]="'modelos.marcarItem' | transloco: { n: indice() + 1 }"
            (change)="selecionar.emit($any($event.target).checked)"
          />
          <span
            class="item-row__handle"
            aria-hidden="true"
            [attr.title]="'modelos.arrastar' | transloco"
            (pointerdown)="arrastavel.set(true)"
            (pointerup)="arrastavel.set(false)"
          >
            <app-icon name="drag_indicator" [size]="20" />
          </span>
        }
        <span class="item-row__n text-muted">{{ indice() + 1 }}</span>
        <div class="an-field item-row__title" [class.an-field-error]="form().controls.titulo.invalid && form().controls.titulo.touched">
          <input
            class="an-input"
            type="text"
            autocomplete="off"
            maxlength="200"
            [id]="'item-titulo-' + indice()"
            formControlName="titulo"
            [attr.aria-label]="'modelos.itemTitulo' | transloco"
            [attr.aria-invalid]="form().controls.titulo.invalid && form().controls.titulo.touched"
          />
        </div>
        <select class="an-input item-row__type" [id]="'item-tipo-' + indice()" formControlName="tipo" [attr.aria-label]="'modelos.itemTipo' | transloco">
          @for (t of tipos; track t) {
            <option [value]="t">{{ 'modelos.tipos.' + t | transloco }}</option>
          }
        </select>
        <label class="check--inline item-row__req">
          <input type="checkbox" formControlName="obrigatorio" /> {{ 'modelos.itemObrigatorio' | transloco }}
        </label>
        <span class="item-row__badges">
          @if (!form().controls.instrucao.value.trim()) {
            <span class="an-badge an-badge-neutral" [attr.title]="'modelos.semInstrucaoDica' | transloco">{{ 'modelos.semInstrucao' | transloco }}</span>
          }
          @if (form().controls.sensivel.value) {
            <span class="an-badge an-badge-info"><app-icon name="lock" [size]="12" />{{ 'modelos.sensivelCurto' | transloco }}</span>
          }
        </span>
        <button
          type="button"
          class="an-btn an-btn-sm an-btn-ghost item-row__more"
          [attr.aria-expanded]="expandido()"
          [attr.aria-controls]="'item-mais-' + indice()"
          (click)="expandido.set(!expandido())"
        >
          {{ (expandido() ? 'modelos.menosOpcoes' : 'modelos.maisOpcoes') | transloco }}
          <app-icon [name]="expandido() ? 'keyboard_arrow_up' : 'keyboard_arrow_down'" [size]="16" />
        </button>
        @if (!somenteLeitura()) {
          <div class="menu">
            <button
              type="button"
              class="icon-btn"
              aria-haspopup="menu"
              [attr.aria-expanded]="menuAberto()"
              [attr.aria-label]="'modelos.acoesDoItem' | transloco: { n: indice() + 1 }"
              [id]="'item-menu-' + indice()"
              (click)="menuAberto.set(!menuAberto())"
              (keydown.escape)="fecharMenu(true)"
            >
              <app-icon name="more_vert" [size]="20" />
            </button>
            @if (menuAberto()) {
              <ul class="menu__list" role="menu" (keydown.escape)="fecharMenu(true)">
                <li role="none">
                  <button type="button" role="menuitem" (click)="acao(duplicar)"><app-icon name="content_copy" [size]="16" />{{ 'modelos.duplicarItem' | transloco }}</button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" [disabled]="indice() === 0" (click)="acao(subir)">
                    <app-icon name="arrow_upward" [size]="16" />{{ 'modelos.subir' | transloco }}
                  </button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" [disabled]="indice() === total() - 1" (click)="acao(descer)">
                    <app-icon name="arrow_downward" [size]="16" />{{ 'modelos.descer' | transloco }}
                  </button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" [disabled]="form().controls.titulo.invalid" (click)="acao(guardar)">
                    <app-icon name="bookmark_add" [size]="16" />{{ 'modelos.guardarItem' | transloco }}
                  </button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" class="menu__danger" (click)="acao(remover)">
                    <app-icon name="delete" [size]="16" />{{ 'comum.remover' | transloco }}
                  </button>
                </li>
              </ul>
            }
          </div>
        }
      </div>
      @if (form().controls.titulo.invalid && form().controls.titulo.touched) {
        <p class="an-field-hint an-field-hint-error item-row__error" role="alert">{{ 'modelos.itemTituloObrigatorio' | transloco }}</p>
      }

      @if (expandido()) {
        <div class="item-row__more-panel stack" [id]="'item-mais-' + indice()">
          <div class="an-field">
            <label class="an-field-label" [attr.for]="'item-instrucao-' + indice()">{{ 'modelos.itemInstrucao' | transloco }}</label>
            <span class="an-field-hint">{{ 'modelos.itemInstrucaoDica' | transloco }}</span>
            <textarea [id]="'item-instrucao-' + indice()" class="an-input" formControlName="instrucao" rows="3" maxlength="1500"></textarea>
          </div>
          <div class="grid-2">
            <div class="an-field">
              <label class="an-field-label" [attr.for]="'item-porque-' + indice()">{{ 'modelos.itemPorQue' | transloco }}</label>
              <span class="an-field-hint">{{ 'modelos.itemPorQueDica' | transloco }}</span>
              <textarea [id]="'item-porque-' + indice()" class="an-input" formControlName="porQue" rows="2" maxlength="300"></textarea>
            </div>
            <div class="an-field">
              <label class="an-field-label" [attr.for]="'item-exemplo-' + indice()">{{ 'modelos.itemExemplo' | transloco }}</label>
              <span class="an-field-hint">{{ 'modelos.itemExemploDica' | transloco }}</span>
              <textarea [id]="'item-exemplo-' + indice()" class="an-input" formControlName="exemplo" rows="2" maxlength="300"></textarea>
            </div>
          </div>
          <div class="an-field">
            <label class="an-field-label" [attr.for]="'item-opcoes-' + indice()">{{ 'modelos.itemOpcoes' | transloco }}</label>
            <span class="an-field-hint">{{ 'modelos.itemOpcoesDica' | transloco }}</span>
            <app-chips-input
              [inputId]="'item-opcoes-' + indice()"
              [value]="form().controls.opcoesNaoSeAplica.value"
              (valueChange)="form().controls.opcoesNaoSeAplica.setValue($event)"
              [placeholder]="'modelos.itemOpcoesPlaceholder' | transloco"
              [commaCommits]="false"
              [maxLength]="80"
              [maxItems]="maxOpcoes"
            />
            @if (!somenteLeitura()) {
              <span class="actions field-extra">
                <span class="text-sm text-muted">{{ 'modelos.itemOpcoesSugestoes' | transloco }}</span>
                @for (chave of sugestoesOpcoes; track chave) {
                  <button class="an-btn an-btn-sm an-btn-ghost" type="button" (click)="sugerirOpcao(chave)">+ {{ chave | transloco }}</button>
                }
              </span>
            }
          </div>
          <div class="item-row__checks">
            <label class="check--inline"><input type="checkbox" formControlName="sensivel" /> {{ 'modelos.itemSensivel' | transloco }}</label>
            @if (form().controls.tipo.value === 'SIM_NAO') {
              <label class="check--inline"><input type="checkbox" formControlName="pedeArquivoSeSim" /> {{ 'modelos.itemPedeArquivo' | transloco }}</label>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class ItemRow {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly i18n = inject(TranslocoService);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly form = input.required<ItemForm>();
  readonly indice = input.required<number>();
  readonly total = input.required<number>();
  readonly selecionado = input(false);
  readonly somenteLeitura = input(false);

  readonly selecionar = output<boolean>();
  readonly duplicar = output<void>();
  readonly subir = output<void>();
  readonly descer = output<void>();
  readonly guardar = output<void>();
  readonly remover = output<void>();
  /** Outro item foi solto aqui: o pai troca as posições. */
  readonly trocou = output<number>();

  protected readonly tipos = TIPOS;
  protected readonly maxOpcoes = MAX_OPCOES;
  protected readonly sugestoesOpcoes = SUGESTOES_OPCOES;
  protected readonly expandido = signal(false);
  protected readonly menuAberto = signal(false);
  protected readonly arrastavel = signal(false);
  protected readonly soltando = signal(false);

  constructor() {
    // Mudança feita de fora (o pai marca vários como opcionais, por exemplo) também atualiza os selos da linha.
    effect((onCleanup) => {
      const subscription = this.form().valueChanges.subscribe(() => this.cdr.markForCheck());
      onCleanup(() => subscription.unsubscribe());
    });
  }

  /** Abre "Mais opções" (por exemplo, para mostrar um campo com problema). */
  expandir(): void {
    this.expandido.set(true);
  }

  protected acao(saida: { emit: () => void }): void {
    this.fecharMenu(true);
    saida.emit();
  }

  protected fecharMenu(devolverFoco: boolean): void {
    if (this.menuAberto()) {
      this.menuAberto.set(false);
      if (devolverFoco) {
        this.host.nativeElement.querySelector<HTMLElement>('.menu .icon-btn')?.focus();
      }
    }
  }

  protected fecharMenuSeFora(evento: Event): void {
    if (this.menuAberto() && !this.host.nativeElement.querySelector('.menu')?.contains(evento.target as Node)) {
      this.menuAberto.set(false);
    }
  }

  protected sugerirOpcao(chave: string): void {
    const texto = this.i18n.translate(chave);
    const controle = this.form().controls.opcoesNaoSeAplica;
    if (controle.value.length < MAX_OPCOES && !controle.value.some((o) => o.toLowerCase() === texto.toLowerCase())) {
      controle.setValue([...controle.value, texto]);
    }
  }

  protected iniciouArrasto(evento: DragEvent): void {
    evento.dataTransfer?.setData('text/plain', String(this.indice()));
    if (evento.dataTransfer) {
      evento.dataTransfer.effectAllowed = 'move';
    }
  }

  protected passouPorCima(evento: DragEvent): void {
    if (!this.somenteLeitura()) {
      evento.preventDefault();
      this.soltando.set(true);
    }
  }

  protected soltou(evento: DragEvent): void {
    evento.preventDefault();
    this.soltando.set(false);
    const origem = Number(evento.dataTransfer?.getData('text/plain'));
    if (Number.isInteger(origem) && origem !== this.indice()) {
      this.trocou.emit(origem);
    }
  }
}
