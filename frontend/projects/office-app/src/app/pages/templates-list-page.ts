import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ModeloResumo, TemplatesApi } from '../core/api';
import { Icon } from '@design/icon';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo da lista de modelos (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="modelos-novo"]', titulo: 'tour.modelosLista.novo.titulo', texto: 'tour.modelosLista.novo.texto' },
  { alvo: '[data-tour="modelos-meus"]', titulo: 'tour.modelosLista.meus.titulo', texto: 'tour.modelosLista.meus.texto' },
  { alvo: '[data-tour="modelos-biblioteca"]', titulo: 'tour.modelosLista.biblioteca.titulo', texto: 'tour.modelosLista.biblioteca.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

@Component({
  selector: 'app-templates-list-page',
  imports: [Icon, RouterLink, TranslocoPipe, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'modelos.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'modelos.subtitulo' | transloco }}</p>
        </div>
        <div class="actions">
          <a class="an-btn an-btn-md an-btn-primary" routerLink="/modelos/novo" data-tour="modelos-novo">{{ 'modelos.novo' | transloco }}</a>
          <app-tour-ajuda tourId="modelos-lista" [passos]="passosTour" [pronto]="carregado()" />
        </div>
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      <h2>{{ 'modelos.meus' | transloco }}</h2>
      <label class="check--inline">
        <input type="checkbox" [checked]="arquivados()" (change)="alternarArquivados()" />
        {{ 'modelos.mostrarArquivados' | transloco }}
      </label>

      <div class="an-card an-card-flush an-table-wrap" data-tour="modelos-meus">
        @if (meus().length === 0) {
          <div class="empty-state">
              <span class="empty-state__icon"><app-icon name="checklist" [size]="28" /></span>
              <p>{{ 'modelos.vazio' | transloco }}</p>
            </div>
        } @else {
          <table class="an-table an-table--stack">
            <thead>
              <tr>
                <th>{{ 'modelos.colNome' | transloco }}</th>
                <th>{{ 'modelos.colCategoria' | transloco }}</th>
                <th>{{ 'modelos.colItens' | transloco }}</th>
                <th>{{ 'modelos.colPrazo' | transloco }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (modelo of meus(); track modelo.id) {
                <tr>
                  <td>
                    <a [routerLink]="['/modelos', modelo.id]">{{ modelo.nome }}</a>
                    @if (modelo.arquivado) {
                      <span class="an-badge an-badge-dotted an-badge-neutral" style="margin-left: 8px">{{ 'modelos.arquivado' | transloco }}</span>
                    }
                  </td>
                  <td><span class="an-badge an-badge-neutral">{{ 'modelos.categorias.' + modelo.categoria | transloco }}</span></td>
                  <td [attr.data-label]="'modelos.colItens' | transloco">{{ modelo.totalItens }}</td>
                  <td [attr.data-label]="'modelos.colPrazo' | transloco">{{ 'modelos.prazoDias' | transloco: { n: modelo.prazoPadraoDias } }}</td>
                  <td>
                    <div class="actions">
                      <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="duplicar(modelo)">
                        {{ 'modelos.duplicar' | transloco }}
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>

      <h2>{{ 'modelos.biblioteca' | transloco }}</h2>
      <p class="text-muted">{{ 'modelos.bibliotecaDica' | transloco }}</p>
      <div class="cards-equal" data-tour="modelos-biblioteca">
        @for (modelo of biblioteca(); track modelo.id) {
          <article class="an-card stack-sm">
            <div class="card-title">
              <h3>{{ modelo.nome }}</h3>
              @if (!modelo.revisadoPorContador) {
                <span class="an-badge an-badge-dotted an-badge-warning">{{ 'modelos.revisarContador' | transloco }}</span>
              }
            </div>
            <p class="text-muted text-sm">{{ modelo.descricao }}</p>
            <p class="text-sm">
              {{ 'modelos.totalItens' | transloco: { n: modelo.totalItens } }} ·
              {{ 'modelos.prazoDias' | transloco: { n: modelo.prazoPadraoDias } }}
            </p>
            <div class="actions">
              <a class="an-btn an-btn-sm an-btn-secondary" [routerLink]="['/modelos', modelo.id]">{{ 'modelos.ver' | transloco }}</a>
              <button class="an-btn an-btn-sm an-btn-primary" type="button" (click)="duplicar(modelo)">
                {{ 'modelos.usar' | transloco }}
              </button>
            </div>
          </article>
        }
      </div>
    </section>
  `,
})
export class TemplatesListPage implements OnInit {
  private readonly api = inject(TemplatesApi);
  private readonly router = inject(Router);

  protected readonly meus = signal<ModeloResumo[]>([]);
  protected readonly biblioteca = signal<ModeloResumo[]>([]);
  protected readonly arquivados = signal(false);
  protected readonly erro = signal('');
  protected readonly passosTour = PASSOS_TOUR;
  /** A lista e a biblioteca já chegaram (ou falharam): é quando o passo a passo tem o que destacar. */
  protected readonly carregado = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      this.biblioteca.set(await this.api.library());
      await this.carregar();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregado.set(true);
    }
  }

  protected async alternarArquivados(): Promise<void> {
    this.arquivados.update((value) => !value);
    await this.carregar();
  }

  /** Copia o modelo (da biblioteca ou do escritório) e abre a cópia para edição. */
  protected async duplicar(modelo: ModeloResumo): Promise<void> {
    this.erro.set('');
    try {
      const copia = await this.api.duplicate(modelo.id);
      await this.router.navigate(['/modelos', copia.id], { state: { copiado: true } });
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  private async carregar(): Promise<void> {
    try {
      this.meus.set(await this.api.list(this.arquivados()));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }
}
