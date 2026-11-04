import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { PassoDoTour, Tour } from './tour';

const chave = (id: string) => `temandei.tour.${id}`;

/**
 * A pessoa já viu este passo a passo neste navegador? Sem armazenamento (janela privada, dados bloqueados) responde que sim:
 * melhor não abrir sozinho a cada visita; o botão de ajuda continua à mão.
 */
export function tourVisto(id: string): boolean {
  try {
    return localStorage.getItem(chave(id)) === '1';
  } catch {
    return true;
  }
}

export function marcarTourVisto(id: string): void {
  try {
    localStorage.setItem(chave(id), '1');
  } catch {
    // sem armazenamento, o passo a passo só volta pelo botão de ajuda
  }
}

/**
 * Botão de ajuda (o "?" redondo) que abre o passo a passo da tela, mais a abertura automática no primeiro acesso: na primeira vez
 * que a tela fica pronta o passo a passo abre sozinho e fica marcado como visto, mesmo que a pessoa o pule. Depois disso, só pelo botão.
 * Se a tela muda de fase (o editor de modelos primeiro pergunta por onde começar), basta trocar o `tourId` e os `passos`: cada id
 * tem a sua própria abertura automática.
 */
@Component({
  selector: 'app-tour-ajuda',
  imports: [Icon, TranslocoPipe, Tour],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button #botao class="icon-btn" type="button" data-tour="ajuda" [attr.aria-label]="'tour.ajuda' | transloco" [attr.title]="'tour.ajuda' | transloco" (click)="abrir()">
      <app-icon name="help" [size]="24" />
    </button>
    @if (aberto()) {
      <app-tour [passos]="passos()" (fechado)="fechar()" />
    }
  `,
})
export class TourAjuda {
  /** Identifica o passo a passo no armazenamento do navegador (ex.: `cliente-novo`). */
  readonly tourId = input.required<string>();
  readonly passos = input.required<PassoDoTour[]>();
  /** A tela terminou de carregar. Só então o passo a passo abre sozinho, para encontrar o que vai destacar. */
  readonly pronto = input(true);

  private readonly injector = inject(Injector);
  private readonly botao = viewChild.required<ElementRef<HTMLButtonElement>>('botao');
  protected readonly aberto = signal(false);
  private decididoPara: string | null = null;

  constructor() {
    effect(() => {
      const id = this.tourId();
      if (!this.pronto() || this.decididoPara === id) {
        return;
      }
      this.decididoPara = id;
      if (!tourVisto(id)) {
        marcarTourVisto(id);
        untracked(() => afterNextRender(() => this.aberto.set(true), { injector: this.injector }));
      }
    });
  }

  protected abrir(): void {
    this.aberto.set(true);
  }

  protected fechar(): void {
    this.aberto.set(false);
    this.botao().nativeElement.focus();
  }
}
