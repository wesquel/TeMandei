import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ModeloResumo } from '../core/api';
import { normalizar } from '../templates/modelo-form';
import { Combobox, OpcaoCombo } from './combobox';

/**
 * Escolher um modelo num campo único que lista e busca (como cliente e etiqueta): os do escritório primeiro, depois os da
 * biblioteca, cada um com a contagem de itens e de onde vem. Mexer no texto depois de escolher desfaz a escolha (`limpar`).
 */
@Component({
  selector: 'app-model-combobox',
  imports: [Combobox],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-combobox
      [inputId]="inputId()"
      [rotuloAria]="rotuloAria()"
      [placeholder]="placeholder()"
      [opcoes]="opcoes()"
      [selecionadoId]="selecionadoId()"
      [selecionadoRotulo]="rotuloSelecionado()"
      (buscar)="busca.set($event)"
      (escolher)="escolher.emit($event)"
      (limpar)="limpar.emit()"
    />
  `,
})
export class ModelCombobox {
  private readonly i18n = inject(TranslocoService);

  readonly inputId = input.required<string>();
  readonly rotuloAria = input.required<string>();
  readonly placeholder = input('');
  readonly proprios = input.required<ModeloResumo[]>();
  readonly biblioteca = input.required<ModeloResumo[]>();
  readonly selecionadoId = input('');

  readonly escolher = output<string>();
  readonly limpar = output<void>();

  protected readonly busca = signal('');

  private readonly todos = computed(() => [
    ...this.proprios().map((m) => ({ m, origem: 'solicitacaoNova.meusModelos' })),
    ...this.biblioteca().map((m) => ({ m, origem: 'solicitacaoNova.biblioteca' })),
  ]);

  protected readonly rotuloSelecionado = computed(() => this.todos().find((x) => x.m.id === this.selecionadoId())?.m.nome ?? '');

  protected readonly opcoes = computed<OpcaoCombo[]>(() => {
    const palavras = normalizar(this.busca()).split(/\s+/).filter(Boolean);
    return this.todos()
      .filter(({ m }) => palavras.every((p) => normalizar(m.nome).includes(p)))
      .map(({ m, origem }) => ({
        id: m.id,
        rotulo: m.nome,
        apoio: `${this.i18n.translate('modelos.totalItens', { n: m.totalItens })} · ${this.i18n.translate(origem)}`,
      }));
  });
}
