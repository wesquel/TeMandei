import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

export interface PassoDoTour {
  /** Seletor do elemento destacado. Sem ele, ou com o elemento fora da tela, o balão aparece no centro, sobre a tela escurecida. */
  alvo?: string;
  /** `retangulo` (padrão, serve para quadrados também) ou `circulo`, que envolve um alvo pequeno, como um botão de ícone. */
  forma?: 'retangulo' | 'circulo';
  /** Chaves de tradução. */
  titulo: string;
  texto: string;
}

interface Moldura {
  top: number;
  left: number;
  width: number;
  height: number;
  /** Sem alvo: a moldura some e só fica a tela escurecida. */
  vazia: boolean;
}

/** Folga entre o alvo e a borda do destaque. */
const FOLGA = 6;
/** Distância mínima do balão até a borda da janela. */
const MARGEM = 12;
/** Distância entre o destaque e o balão. */
const VAO = 14;

let sequencia = 0;

/**
 * Passo a passo sobre a tela: escurece tudo e deixa só o elemento do passo à vista, num retângulo ou num círculo, com um balão ao
 * lado que explica o que ele faz. Use dentro de um `@if` (abre ao ser criado); `fechado` avisa quando a pessoa chegou ao fim, pulou
 * ou apertou Esc. Enquanto está aberto o resto da tela não recebe cliques e o Tab fica preso no balão.
 */
@Component({
  selector: 'app-tour',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'aoTeclar($event)', '(window:resize)': 'medir()' },
  template: `
    <div class="tour__bloqueio" aria-hidden="true"></div>
    <div
      class="tour__foco"
      aria-hidden="true"
      [class.tour__foco--circulo]="passo().forma === 'circulo'"
      [class.tour__foco--vazio]="moldura().vazia"
      [style.top.px]="moldura().top"
      [style.left.px]="moldura().left"
      [style.width.px]="moldura().width"
      [style.height.px]="moldura().height"
    ></div>
    <div
      #balao
      class="tour__balao"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      [class.tour__balao--oculto]="!medido()"
      [attr.aria-labelledby]="idTitulo"
      [attr.aria-describedby]="idTexto"
      [style.top.px]="posicao().top"
      [style.left.px]="posicao().left"
    >
      <p class="tour__contador">{{ 'tour.contador' | transloco: { atual: indice() + 1, total: passos().length } }}</p>
      <h2 class="tour__titulo" [id]="idTitulo">{{ passo().titulo | transloco }}</h2>
      <p class="tour__texto" [id]="idTexto">{{ passo().texto | transloco }}</p>
      <div class="tour__acoes">
        @if (!ultimo()) {
          <button class="an-btn an-btn-sm an-btn-ghost" type="button" data-tour-pular (click)="fechar()">{{ 'tour.pular' | transloco }}</button>
        }
        <span class="tour__espaco"></span>
        @if (indice() > 0) {
          <button class="an-btn an-btn-sm an-btn-secondary" type="button" data-tour-voltar (click)="voltar()">{{ 'tour.voltar' | transloco }}</button>
        }
        <button class="an-btn an-btn-sm an-btn-primary" type="button" data-tour-avancar (click)="avancar()">
          {{ (ultimo() ? 'tour.concluir' : 'tour.proximo') | transloco }}
        </button>
      </div>
    </div>
  `,
})
export class Tour {
  readonly passos = input.required<PassoDoTour[]>();
  readonly fechado = output<void>();

  private readonly injector = inject(Injector);
  private readonly balao = viewChild.required<ElementRef<HTMLElement>>('balao');

  protected readonly indice = signal(0);
  protected readonly passo = computed(() => this.passos()[this.indice()]);
  protected readonly ultimo = computed(() => this.indice() === this.passos().length - 1);
  protected readonly moldura = signal<Moldura>({ top: 0, left: 0, width: 0, height: 0, vazia: true });
  protected readonly posicao = signal({ top: 0, left: 0 });
  /** O balão só aparece depois de medido, senão piscaria no canto da tela antes de ir para o lugar. */
  protected readonly medido = signal(false);

  private readonly id = ++sequencia;
  protected readonly idTitulo = `tour-titulo-${this.id}`;
  protected readonly idTexto = `tour-texto-${this.id}`;

  constructor() {
    // A cada passo: leva o alvo para a vista, mede e põe o foco no balão (o leitor de tela lê o título e o texto).
    effect(() => {
      const passo = this.passo();
      untracked(() => afterNextRender(() => this.preparar(passo), { injector: this.injector }));
    });
    // Rolar a página (ou qualquer área com rolagem própria) move o alvo: o destaque acompanha.
    const aoRolar = () => this.medir();
    window.addEventListener('scroll', aoRolar, { capture: true, passive: true });
    inject(DestroyRef).onDestroy(() => window.removeEventListener('scroll', aoRolar, { capture: true }));
  }

  protected avancar(): void {
    if (this.ultimo()) {
      this.fechar();
    } else {
      this.indice.update((i) => i + 1);
    }
  }

  protected voltar(): void {
    this.indice.update((i) => Math.max(0, i - 1));
  }

  protected fechar(): void {
    this.fechado.emit();
  }

  protected aoTeclar(evento: KeyboardEvent): void {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      evento.stopPropagation();
      this.fechar();
    } else if (evento.key === 'Tab') {
      this.prenderOTab(evento);
    }
  }

  /** O Tab só anda entre os botões do balão: a tela de trás está coberta e não deve receber foco. */
  private prenderOTab(evento: KeyboardEvent): void {
    const balao = this.balao().nativeElement;
    const botoes = Array.from(balao.querySelectorAll<HTMLElement>('button:not([disabled])'));
    const primeiro = botoes[0];
    const ultimo = botoes[botoes.length - 1];
    const ativo = document.activeElement;
    if (!ativo || !balao.contains(ativo)) {
      evento.preventDefault();
      primeiro?.focus();
    } else if (evento.shiftKey && (ativo === primeiro || ativo === balao)) {
      evento.preventDefault();
      ultimo?.focus();
    } else if (!evento.shiftKey && ativo === ultimo) {
      evento.preventDefault();
      primeiro?.focus();
    }
  }

  private preparar(passo: PassoDoTour): void {
    this.alvoDe(passo)?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    this.medir();
    this.balao().nativeElement.focus({ preventScroll: true });
  }

  private alvoDe(passo: PassoDoTour): HTMLElement | null {
    return passo.alvo ? document.querySelector<HTMLElement>(passo.alvo) : null;
  }

  protected medir(): void {
    const passo = this.passo();
    if (!passo) {
      return;
    }
    const caixa = this.alvoDe(passo)?.getBoundingClientRect();
    let moldura: Moldura;
    if (caixa && (caixa.width > 0 || caixa.height > 0)) {
      let { top, left, width, height } = caixa;
      if (passo.forma === 'circulo') {
        const lado = Math.max(width, height);
        top -= (lado - height) / 2;
        left -= (lado - width) / 2;
        width = height = lado;
      }
      moldura = { top: top - FOLGA, left: left - FOLGA, width: width + 2 * FOLGA, height: height + 2 * FOLGA, vazia: false };
    } else {
      moldura = { top: innerHeight / 2, left: innerWidth / 2, width: 0, height: 0, vazia: true };
    }
    this.moldura.set(moldura);
    this.posicao.set(this.posicionar(moldura));
    this.medido.set(true);
  }

  /**
   * Abaixo do destaque se couber; senão acima; senão ao lado (alvo alto, como um cartão grande), alinhado ao topo dele; por último, no
   * pé da janela, sobre o alvo (raro). Sem alvo, no centro.
   */
  private posicionar(moldura: Moldura): { top: number; left: number } {
    const balao = this.balao().nativeElement;
    const largura = Math.min(balao.offsetWidth, innerWidth - 2 * MARGEM);
    const altura = balao.offsetHeight;
    if (moldura.vazia) {
      return { top: Math.max(MARGEM, (innerHeight - altura) / 2), left: Math.max(MARGEM, (innerWidth - largura) / 2) };
    }
    const abaixo = innerHeight - (moldura.top + moldura.height) - VAO - MARGEM;
    const acima = moldura.top - VAO - MARGEM;
    let top: number;
    if (abaixo >= altura) {
      top = moldura.top + moldura.height + VAO;
    } else if (acima >= altura) {
      top = moldura.top - VAO - altura;
    } else {
      const aDireita = innerWidth - (moldura.left + moldura.width) - VAO - MARGEM;
      const aEsquerda = moldura.left - VAO - MARGEM;
      const noAlto = Math.min(Math.max(MARGEM, moldura.top), Math.max(MARGEM, innerHeight - altura - MARGEM));
      if (aDireita >= largura) {
        return { top: noAlto, left: moldura.left + moldura.width + VAO };
      }
      if (aEsquerda >= largura) {
        return { top: noAlto, left: moldura.left - VAO - largura };
      }
      top = Math.max(MARGEM, innerHeight - altura - MARGEM);
    }
    const centro = moldura.left + moldura.width / 2;
    const left = Math.min(Math.max(MARGEM, centro - largura / 2), Math.max(MARGEM, innerWidth - largura - MARGEM));
    return { top, left };
  }
}
