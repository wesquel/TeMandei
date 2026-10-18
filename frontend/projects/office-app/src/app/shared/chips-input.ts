import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, model, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

let sequence = 0;

/**
 * Campo de etiquetas: digite e aperte Enter (ou vírgula, se `commaCommits`); Backspace apaga a última. Bidirecional: `[(value)]`.
 * Serve também para frases curtas (as opções de "não se aplica"): sem vírgula como separador, com limite de tamanho e de quantidade.
 * Com `sugestoes`, vira também uma lista (padrão combobox do WAI-ARIA): ao focar mostra as já existentes, ao digitar filtra e oferece
 * criar a nova. Setas movem, Enter escolhe a destacada (sem destaque, cria o que foi digitado), Esc fecha.
 */
@Component({
  selector: 'app-chips-input',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'fecharSeFora($event)' },
  template: `
    <div class="combo">
      <div class="chips">
        @for (chip of value(); track chip) {
          <span class="chip">
            {{ chip }}
            <button type="button" (click)="remove(chip)" [attr.aria-label]="('comum.remover' | transloco) + ': ' + chip">×</button>
          </span>
        }
        @if (value().length < maxItems()) {
          <input [id]="inputId()" type="text" [placeholder]="placeholder()" [value]="draft()" [attr.maxlength]="maxLength()"
                 [attr.role]="comLista() ? 'combobox' : null" [attr.aria-autocomplete]="comLista() ? 'list' : null"
                 [attr.aria-expanded]="comLista() ? mostrarLista() : null" [attr.aria-controls]="comLista() ? listaId : null"
                 [attr.aria-activedescendant]="mostrarLista() && ativa() >= 0 ? opcaoId(ativa()) : null"
                 autocomplete="off" (input)="digitou($any($event.target).value)" (keydown)="onKey($event)"
                 (focus)="abrir()" (click)="abrir()" (blur)="aoSair()" />
        }
      </div>
      @if (mostrarLista()) {
        <ul class="combo__list" role="listbox" [id]="listaId" [attr.aria-label]="'comum.opcoesExistentes' | transloco">
          @for (o of opcoes(); track o.texto; let i = $index) {
            <li class="combo__option" role="option" [id]="opcaoId(i)" [class.combo__option--active]="i === ativa()" aria-selected="false"
                (pointerdown)="$event.preventDefault()" (click)="escolher(o.texto)" (pointermove)="ativa.set(i)">
              @if (o.nova) {
                <span class="combo__label">{{ 'comum.criarNova' | transloco: { nome: o.texto } }}</span>
              } @else {
                <span class="combo__label">{{ o.texto }}</span>
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
})
export class ChipsInput {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly value = model<string[]>([]);
  readonly inputId = input('etiquetas');
  readonly placeholder = input('');
  readonly commaCommits = input(true);
  readonly maxLength = input<number | null>(null);
  readonly maxItems = input(Number.POSITIVE_INFINITY);
  /** Opções já existentes para sugerir; vazio = campo livre, sem lista. */
  readonly sugestoes = input<string[]>([]);
  protected readonly draft = signal('');
  protected readonly listaId = `chips-lista-${++sequence}`;
  protected readonly aberto = signal(false);
  protected readonly ativa = signal(-1);

  protected readonly comLista = computed(() => this.sugestoes().length > 0);
  /** As sugestões que ainda não viraram etiqueta e combinam com o que foi digitado, mais "criar" se o texto for novo. */
  protected readonly opcoes = computed(() => {
    const busca = normalizar(this.draft());
    const escolhidas = new Set(this.value().map(normalizar));
    const lista: { texto: string; nova: boolean }[] = this.sugestoes()
      .filter((s) => !escolhidas.has(normalizar(s)) && normalizar(s).includes(busca))
      .map((texto) => ({ texto, nova: false }));
    const digitado = this.limpar(this.draft());
    if (digitado && !escolhidas.has(normalizar(digitado)) && !lista.some((o) => normalizar(o.texto) === normalizar(digitado))) {
      lista.push({ texto: digitado, nova: true });
    }
    return lista;
  });
  protected readonly mostrarLista = computed(() => this.comLista() && this.aberto() && this.opcoes().length > 0 && this.value().length < this.maxItems());

  protected opcaoId(i: number): string {
    return `${this.listaId}-${i}`;
  }

  protected abrir(): void {
    this.aberto.set(true);
  }

  protected digitou(valor: string): void {
    this.draft.set(valor);
    this.aberto.set(true);
    this.ativa.set(-1);
  }

  protected onKey(event: KeyboardEvent): void {
    const total = this.opcoes().length;
    const navegando = this.mostrarLista();
    if (event.key === 'ArrowDown' && this.comLista()) {
      event.preventDefault();
      if (!this.aberto()) {
        this.aberto.set(true);
      } else if (total > 0) {
        this.ativa.set((this.ativa() + 1) % total);
      }
    } else if (event.key === 'ArrowUp' && navegando) {
      event.preventDefault();
      this.ativa.set((this.ativa() - 1 + total) % total);
    } else if (event.key === 'Escape' && navegando) {
      event.preventDefault();
      this.aberto.set(false);
    } else if (event.key === 'Enter' && navegando && this.ativa() >= 0) {
      event.preventDefault();
      this.escolher(this.opcoes()[this.ativa()].texto);
    } else if (event.key === 'Enter' || (event.key === ',' && this.commaCommits())) {
      event.preventDefault();
      this.commit();
    } else if (event.key === 'Backspace' && this.draft() === '' && this.value().length > 0) {
      this.value.set(this.value().slice(0, -1));
    }
  }

  protected escolher(texto: string): void {
    this.draft.set(texto);
    this.commit();
  }

  protected commit(): void {
    const text = this.limpar(this.draft());
    this.draft.set('');
    this.ativa.set(-1);
    if (text && this.value().length < this.maxItems() && !this.value().some((chip) => chip.toLowerCase() === text.toLowerCase())) {
      this.value.set([...this.value(), text]);
    }
  }

  protected aoSair(): void {
    this.aberto.set(false);
    this.commit();
  }

  protected remove(chip: string): void {
    this.value.set(this.value().filter((c) => c !== chip));
  }

  protected fecharSeFora(evento: Event): void {
    if (this.aberto() && !this.host.nativeElement.contains(evento.target as Node)) {
      this.aberto.set(false);
    }
  }

  private limpar(texto: string): string {
    return (this.commaCommits() ? texto.replace(/,/g, ' ') : texto).trim().replace(/\s+/g, ' ');
  }
}

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}
