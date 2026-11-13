import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';

interface Capitulo {
  /** Instante do vídeo em que o capítulo começa. */
  segundos: number;
  /** Chave de texto do capítulo, dentro de `tutoriais.<id>.capitulos`. */
  chave: string;
}

interface Tutorial {
  /** Também é a chave de texto: `tutoriais.<id>.titulo` e `tutoriais.<id>.descricao`. */
  id: string;
  /** Identificador do vídeo no YouTube (valor fixo do código, nunca vem de entrada de usuário). */
  youtubeId: string;
  /** Capa hospedada aqui (public/), para a página não carregar nada do YouTube antes do clique. */
  capa: string;
  minutos: number;
  capitulos: Capitulo[];
}

/** Os tutoriais, na ordem em que aparecem. Para acrescentar um vídeo novo: uma entrada aqui e os textos em `tutoriais.<id>.*`. */
export const TUTORIAIS: Tutorial[] = [
  {
    id: 'passoAPasso',
    youtubeId: 'yuId45dIIuI',
    capa: '/imagens/tutoriais/passo-a-passo.jpg',
    minutos: 4,
    capitulos: [
      { segundos: 0, chave: 'abertura' },
      { segundos: 18, chave: 'cliente' },
      { segundos: 52, chave: 'pedido' },
      { segundos: 62, chave: 'link' },
      { segundos: 97, chave: 'envio' },
      { segundos: 136, chave: 'acompanhar' },
      { segundos: 149, chave: 'lembrete' },
      { segundos: 171, chave: 'conclui' },
      { segundos: 180, chave: 'zip' },
      { segundos: 225, chave: 'fechamento' },
    ],
  },
];

/**
 * Tutoriais em vídeo, dentro da conta. O player do YouTube (endereço sem cookies, youtube-nocookie.com) só entra na página DEPOIS do
 * clique em "assistir": até lá a pessoa vê uma capa nossa e nada do Google é carregado. Os capítulos reabrem o vídeo no minuto certo.
 */
@Component({
  selector: 'app-tutorials-page',
  imports: [TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'tutoriais.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'tutoriais.subtitulo' | transloco }}</p>
        </div>
      </header>

      @for (t of tutoriais; track t.id) {
        <article class="an-card stack" [attr.data-tutorial]="t.id">
          <div class="card-title">
            <h2>{{ 'tutoriais.' + t.id + '.titulo' | transloco }}</h2>
            <span class="text-sm text-muted">{{ 'tutoriais.minutos' | transloco: { minutos: t.minutos } }}</span>
          </div>
          <p class="text-muted">{{ 'tutoriais.' + t.id + '.descricao' | transloco }}</p>

          <div class="video-embed">
            @if (inicio()[t.id] === undefined) {
              <img [src]="t.capa" alt="" loading="lazy" />
              <button
                type="button"
                class="video-embed__play"
                data-tocar
                [attr.aria-label]="'tutoriais.capa' | transloco: { titulo: ('tutoriais.' + t.id + '.titulo' | transloco) }"
                (click)="tocar(t, 0)"
              >
                <app-icon name="play_circle" [size]="72" />
              </button>
            } @else {
              <iframe
                [src]="urlDoVideo(t)"
                [attr.title]="'tutoriais.' + t.id + '.titulo' | transloco"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowfullscreen
                referrerpolicy="strict-origin-when-cross-origin"
              ></iframe>
            }
          </div>
          <p class="text-sm text-muted">
            {{ 'tutoriais.avisoYoutube' | transloco }}
            <a [href]="'https://www.youtube.com/watch?v=' + t.youtubeId" target="_blank" rel="noopener">{{ 'tutoriais.abrirYoutube' | transloco }}</a>
          </p>

          <div class="stack-sm">
            <h3 class="text-sm">{{ 'tutoriais.capitulos' | transloco }}</h3>
            <ul class="tutorial-capitulos">
              @for (c of t.capitulos; track c.segundos) {
                <li>
                  <button type="button" class="an-btn an-btn-sm an-btn-secondary" data-capitulo (click)="tocar(t, c.segundos)">
                    <span class="mono">{{ marca(c.segundos) }}</span>
                    {{ 'tutoriais.' + t.id + '.capitulos.' + c.chave | transloco }}
                  </button>
                </li>
              }
            </ul>
          </div>
        </article>
      }
    </section>
  `,
})
export class TutorialsPage {
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly tutoriais = TUTORIAIS;

  /** Para cada tutorial já aberto, o segundo em que o vídeo começa. Ausente = ainda mostra só a capa. */
  protected readonly inicio = signal<Record<string, number>>({});
  /** O mesmo endereço tem que devolver o MESMO objeto, senão o Angular recarrega o player a cada verificação. */
  private readonly enderecos = new Map<string, SafeResourceUrl>();

  protected tocar(tutorial: Tutorial, segundos: number): void {
    this.inicio.update((atual) => ({ ...atual, [tutorial.id]: segundos }));
  }

  protected urlDoVideo(tutorial: Tutorial): SafeResourceUrl {
    const segundos = Math.max(0, Math.floor(this.inicio()[tutorial.id] ?? 0));
    const chave = `${tutorial.youtubeId}:${segundos}`;
    let url = this.enderecos.get(chave);
    if (!url) {
      // só entram aqui o identificador fixo do código e um número inteiro: nada que a pessoa digite
      url = this.sanitizer.bypassSecurityTrustResourceUrl(
        `https://www.youtube-nocookie.com/embed/${tutorial.youtubeId}?autoplay=1&rel=0&start=${segundos}`,
      );
      this.enderecos.set(chave, url);
    }
    return url;
  }

  /** 97 -> "1:37". */
  protected marca(segundos: number): string {
    return `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`;
  }
}
