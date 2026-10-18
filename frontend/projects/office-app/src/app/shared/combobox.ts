import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';

/** Uma opção da lista: o texto principal e, se houver, uma linha de apoio (por exemplo, o contato principal). */
export interface OpcaoCombo {
  id: string;
  rotulo: string;
  apoio?: string | null;
}

let sequence = 0;

/**
 * Campo único que lista e busca ao mesmo tempo (padrão "combobox" do WAI-ARIA). Ao focar, mostra as opções; ao digitar, o pai
 * recebe o texto em `buscar` e devolve as opções filtradas; escolher uma opção preenche o campo e avisa em `escolher`. Mexer no
 * texto depois de escolher desfaz a escolha (`limpar`), para o campo nunca mostrar um nome e valer outro.
 * Teclado: setas movem, Enter escolhe, Esc fecha, Tab sai.
 */
@Component({
  selector: 'app-combobox',
  imports: [Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'fecharSeFora($event)' },
  template: `
    <div class="combo">
      <div class="an-input-wrap">
        <app-icon name="search" />
        <input
          class="an-input"
          [id]="inputId()"
          type="text"
          role="combobox"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          aria-autocomplete="list"
          [attr.aria-expanded]="aberto()"
          [attr.aria-controls]="listaId"
          [attr.aria-activedescendant]="ativa() >= 0 ? opcaoId(ativa()) : null"
          [attr.aria-label]="rotuloAria()"
          [placeholder]="placeholder()"
          [value]="texto()"
          (input)="digitou($any($event.target).value)"
          (focus)="abrir()"
          (click)="abrir()"
          (keydown)="teclou($event)"
        />
      </div>
      @if (aberto()) {
        <ul class="combo__list" role="listbox" [id]="listaId" [attr.aria-label]="rotuloAria()">
          @for (o of opcoes(); track o.id; let i = $index) {
            <li
              class="combo__option"
              role="option"
              [id]="opcaoId(i)"
              [class.combo__option--active]="i === ativa()"
              [attr.aria-selected]="o.id === selecionadoId()"
              (pointerdown)="$event.preventDefault()"
              (click)="escolherOpcao(o)"
              (pointermove)="ativa.set(i)"
            >
              <span class="combo__label">{{ o.rotulo }}</span>
              @if (o.apoio) {
                <span class="combo__hint">{{ o.apoio }}</span>
              }
            </li>
          } @empty {
            <li class="combo__empty" role="presentation">{{ vazio() || ('comum.nenhumResultado' | transloco) }}</li>
          }
        </ul>
      }
    </div>
  `,
})
export class Combobox {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly inputId = input.required<string>();
  readonly rotuloAria = input.required<string>();
  readonly placeholder = input('');
  readonly vazio = input('');
  readonly opcoes = input.required<OpcaoCombo[]>();
  /** A opção escolhida e o texto que a representa; vazios = nada escolhido. */
  readonly selecionadoId = input('');
  readonly selecionadoRotulo = input('');

  readonly buscar = output<string>();
  readonly escolher = output<string>();
  readonly limpar = output<void>();

  protected readonly listaId = `combo-lista-${++sequence}`;
  protected readonly aberto = signal(false);
  protected readonly ativa = signal(-1);
  /** O que a pessoa está digitando; enquanto não mexe, vale o nome da opção escolhida. */
  private readonly digitado = signal<string | null>(null);
  protected readonly texto = computed(() => this.digitado() ?? this.selecionadoRotulo());

  protected opcaoId(i: number): string {
    return `${this.listaId}-${i}`;
  }

  protected abrir(): void {
    if (!this.aberto()) {
      this.aberto.set(true);
      this.ativa.set(Math.max(0, this.opcoes().findIndex((o) => o.id === this.selecionadoId())));
    }
  }

  protected digitou(valor: string): void {
    this.digitado.set(valor);
    if (this.selecionadoId()) {
      this.limpar.emit();
    }
    this.aberto.set(true);
    this.ativa.set(0);
    this.buscar.emit(valor);
  }

  protected escolherOpcao(opcao: OpcaoCombo): void {
    this.digitado.set(null);
    this.aberto.set(false);
    this.escolher.emit(opcao.id);
  }

  protected teclou(evento: KeyboardEvent): void {
    const total = this.opcoes().length;
    switch (evento.key) {
      case 'ArrowDown':
        evento.preventDefault();
        if (!this.aberto()) {
          this.abrir();
        } else if (total > 0) {
          this.ativa.set((this.ativa() + 1) % total);
        }
        break;
      case 'ArrowUp':
        evento.preventDefault();
        if (this.aberto() && total > 0) {
          this.ativa.set((this.ativa() - 1 + total) % total);
        }
        break;
      case 'Home':
        if (this.aberto() && total > 0) {
          evento.preventDefault();
          this.ativa.set(0);
        }
        break;
      case 'End':
        if (this.aberto() && total > 0) {
          evento.preventDefault();
          this.ativa.set(total - 1);
        }
        break;
      case 'Enter':
        if (this.aberto() && this.ativa() >= 0 && this.ativa() < total) {
          evento.preventDefault();
          this.escolherOpcao(this.opcoes()[this.ativa()]);
        }
        break;
      case 'Escape':
        if (this.aberto()) {
          evento.preventDefault();
          this.aberto.set(false);
        }
        break;
      case 'Tab':
        this.aberto.set(false);
        break;
    }
  }

  protected fecharSeFora(evento: Event): void {
    if (this.aberto() && !this.host.nativeElement.contains(evento.target as Node)) {
      this.aberto.set(false);
    }
  }
}
