import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { map } from 'rxjs';

/** Os documentos, na ordem em que aparecem no índice. As chaves de texto são `legal.<doc>.*`. */
export const DOCUMENTOS_LEGAIS = ['termos', 'privacidade', 'dpa', 'suboperadores', 'retencao', 'seguranca'] as const;
type Documento = (typeof DOCUMENTOS_LEGAIS)[number];

interface Secao {
  titulo: string;
  texto: string;
}

/**
 * Páginas legais do app (Termos, Privacidade, DPA, suboperadores, retenção e segurança). São RASCUNHOS até o advogado revisar, e
 * dizem isso no topo de cada uma. Públicas (sem login), porque o contrato começa antes do cadastro. O texto descreve o que o
 * sistema realmente faz e não promete o que ele não faz (por exemplo, não há antivírus).
 */
@Component({
  selector: 'app-legal-page',
  imports: [RouterLink, TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legal">
      <header class="legal__head">
        <a class="auth-page__brand" routerLink="/">TeMandei</a>
        <nav class="legal__nav" [attr.aria-label]="'legal.indice' | transloco">
          @for (d of documentos; track d) {
            <a [routerLink]="['/legal', d]" [class.legal__nav--on]="d === doc()">{{ 'legal.' + d + '.titulo' | transloco }}</a>
          }
        </nav>
      </header>

      <main class="legal__body">
        <p class="an-alert an-alert-warning" role="note"><app-icon name="gavel" [size]="18" />{{ 'legal.rascunho' | transloco }}</p>
        <h1>{{ 'legal.' + doc() + '.titulo' | transloco }}</h1>
        <p class="text-muted">{{ 'legal.' + doc() + '.resumo' | transloco }}</p>
        @for (s of secoes(); track $index) {
          <section class="legal__section">
            <h2>{{ s.titulo }}</h2>
            @for (p of paragrafos(s.texto); track $index) {
              <p>{{ p }}</p>
            }
          </section>
        }
        <p class="text-sm text-muted">{{ 'legal.atualizado' | transloco }}</p>
      </main>
    </div>
  `,
})
export class LegalPage {
  private readonly route = inject(ActivatedRoute);
  private readonly i18n = inject(TranslocoService);

  protected readonly documentos = DOCUMENTOS_LEGAIS;
  protected readonly doc = toSignal(
    this.route.paramMap.pipe(
      map((params) => {
        const valor = params.get('doc') as Documento | null;
        return valor && (DOCUMENTOS_LEGAIS as readonly string[]).includes(valor) ? valor : 'termos';
      }),
    ),
    { initialValue: 'termos' as Documento },
  );
  protected readonly secoes = computed<Secao[]>(() => {
    const objeto = this.i18n.translateObject(`legal.${this.doc()}.secoes`) as Record<string, Secao> | string;
    return typeof objeto === 'object' && objeto ? Object.values(objeto) : [];
  });

  protected paragrafos(texto: string): string[] {
    return texto.split('\n\n');
  }
}
