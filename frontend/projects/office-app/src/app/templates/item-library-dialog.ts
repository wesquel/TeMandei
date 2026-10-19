import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ItemBase } from '../core/api';
import { Dialog } from '../shared/dialog';
import { filtrarCatalogo, normalizar } from './modelo-form';

/** Filtros da janela: tudo, o que é do escritório (guardado ou já usado) ou uma categoria do catálogo. */
const FILTROS = ['TODOS', 'MEUS', 'IRPF', 'FECHAMENTO_MENSAL', 'ADMISSAO', 'ABERTURA_EMPRESA', 'GERAL'];

/**
 * Janela da biblioteca de itens: busca (sem acento nem maiúscula), filtro por categoria e várias marcas de uma vez. Os itens
 * que o escritório guardou ou já usou aparecem primeiro. O que já está no modelo vem marcado como "já no modelo".
 */
@Component({
  selector: 'app-item-library-dialog',
  imports: [Dialog, Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog [title]="'modelos.biblioteca2.titulo' | transloco" variant="wide" (closed)="closed.emit()">
      <div class="lib">
        <div class="lib__filters">
          <div class="an-input-wrap lib__search">
            <app-icon name="search" />
            <input
              id="biblioteca-busca"
              class="an-input"
              type="search"
              autocomplete="off"
              autofocus
              [placeholder]="'modelos.biblioteca2.buscar' | transloco"
              [attr.aria-label]="'modelos.biblioteca2.buscar' | transloco"
              [value]="busca()"
              (input)="busca.set($any($event.target).value)"
            />
          </div>
          <select
            id="biblioteca-filtro"
            class="an-input lib__category"
            [attr.aria-label]="'modelos.biblioteca2.filtro' | transloco"
            [value]="filtro()"
            (change)="filtroEscolhido.set($any($event.target).value)"
          >
            @for (f of filtros; track f) {
              <option [value]="f">{{ (f === 'TODOS' || f === 'MEUS' ? 'modelos.biblioteca2.' + f : 'modelos.categorias.' + f) | transloco }}</option>
            }
          </select>
        </div>

        <ul class="lib__list" role="list" data-biblioteca>
          @for (item of visiveis(); track item.id) {
            <li class="lib__item" [class.lib__item--used]="jaNoModelo(item)">
              <label class="lib__pick">
                <input
                  type="checkbox"
                  [checked]="marcados().has(item.id)"
                  [disabled]="jaNoModelo(item)"
                  (change)="alternar(item.id, $any($event.target).checked)"
                />
                <span class="lib__text">
                  <span class="lib__title">{{ item.titulo }}</span>
                  <span class="lib__meta text-sm text-muted">
                    {{ 'modelos.tipos.' + item.tipo | transloco }}@if (item.obrigatorio) { · {{ 'modelos.itemObrigatorio' | transloco }} }
                    @if (resumoInstrucao(item); as r) { · {{ r }} }
                  </span>
                </span>
              </label>
              <span class="lib__badges">
                @if (jaNoModelo(item)) {
                  <span class="an-badge an-badge-neutral">{{ 'modelos.biblioteca2.jaNoModelo' | transloco }}</span>
                }
                @if (item.origem === 'PROPRIO') {
                  <span class="an-badge an-badge-info">{{ 'modelos.biblioteca2.meu' | transloco }}</span>
                } @else if (item.origem === 'USADO') {
                  <span class="an-badge an-badge-neutral">{{ 'modelos.biblioteca2.usado' | transloco }}</span>
                }
              </span>
              @if (item.origem === 'PROPRIO') {
                <button
                  type="button"
                  class="icon-btn"
                  [attr.aria-label]="'modelos.biblioteca2.apagar' | transloco: { titulo: item.titulo }"
                  (click)="apagarProprio.emit(item.id)"
                >
                  <app-icon name="delete" [size]="18" />
                </button>
              }
            </li>
          } @empty {
            <li class="lib__empty text-muted">{{ 'modelos.biblioteca2.nada' | transloco }}</li>
          }
        </ul>
        <p class="text-sm text-muted">{{ 'modelos.biblioteca2.revisar' | transloco }}</p>
      </div>
      <div dialogActions>
        <button type="button" class="an-btn an-btn-md an-btn-secondary" (click)="closed.emit()">{{ 'comum.cancelar' | transloco }}</button>
        <button type="button" class="an-btn an-btn-md an-btn-primary" id="biblioteca-adicionar" [disabled]="marcados().size === 0" (click)="confirmar()">
          {{ 'modelos.biblioteca2.adicionar' | transloco: { n: marcados().size } }}
        </button>
      </div>
    </app-dialog>
  `,
})
export class ItemLibraryDialog {
  readonly catalogo = input.required<ItemBase[]>();
  /** Títulos que o modelo já tem. */
  readonly titulosNoModelo = input.required<string[]>();
  readonly categoriaInicial = input('');

  readonly adicionar = output<ItemBase[]>();
  readonly apagarProprio = output<string>();
  readonly closed = output<void>();

  protected readonly filtros = FILTROS;
  protected readonly busca = signal('');
  protected readonly filtroEscolhido = signal<string | null>(null);
  protected readonly filtro = computed(() => this.filtroEscolhido() ?? (FILTROS.includes(this.categoriaInicial()) ? this.categoriaInicial() : 'TODOS'));
  protected readonly marcados = signal<Set<string>>(new Set());

  private readonly existentes = computed(() => new Set(this.titulosNoModelo().map(normalizar)));

  protected readonly visiveis = computed(() => {
    const filtro = this.filtro();
    const porFiltro = this.catalogo().filter((i) =>
      filtro === 'TODOS' ? true : filtro === 'MEUS' ? i.origem !== 'BASE' : i.origem === 'BASE' && i.categoria === filtro,
    );
    return filtrarCatalogo(porFiltro, this.busca());
  });

  protected jaNoModelo(item: ItemBase): boolean {
    return this.existentes().has(normalizar(item.titulo));
  }

  protected resumoInstrucao(item: ItemBase): string {
    const primeira = (item.instrucao ?? '').split('\n').map((l) => l.replace(/^\s*(?:\d+[.)]|[-•*])\s+/, '').trim()).find(Boolean) ?? '';
    return primeira.length > 90 ? primeira.slice(0, 87) + '…' : primeira;
  }

  protected alternar(id: string, marcado: boolean): void {
    const novo = new Set(this.marcados());
    if (marcado) {
      novo.add(id);
    } else {
      novo.delete(id);
    }
    this.marcados.set(novo);
  }

  protected confirmar(): void {
    const ids = this.marcados();
    this.adicionar.emit(this.catalogo().filter((i) => ids.has(i.id)));
  }
}
