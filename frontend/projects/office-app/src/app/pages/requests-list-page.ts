import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { Pagina, RequestsApi, ResumoSolicitacao } from '../core/api';
import { iniciais } from '../shared/formato';
import { classeStatusSolicitacao } from '../shared/status';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo da lista de solicitações (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="solic-nova"]', titulo: 'tour.solicitacoes.nova.titulo', texto: 'tour.solicitacoes.nova.texto' },
  { alvo: '[data-tour="solic-busca"]', titulo: 'tour.solicitacoes.busca.titulo', texto: 'tour.solicitacoes.busca.texto' },
  { alvo: '[data-tour="solic-filtros"]', titulo: 'tour.solicitacoes.filtros.titulo', texto: 'tour.solicitacoes.filtros.texto' },
  { alvo: '[data-tour="solic-tabela"]', titulo: 'tour.solicitacoes.tabela.titulo', texto: 'tour.solicitacoes.tabela.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

@Component({
  selector: 'app-requests-list-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, Icon, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'solicitacoes.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'solicitacoes.subtitulo' | transloco }}</p>
        </div>
        <div class="actions">
          <a class="an-btn an-btn-md an-btn-primary" routerLink="/solicitacoes/nova" data-tour="solic-nova"><app-icon name="add" />{{ 'solicitacoes.nova' | transloco }}</a>
          <app-tour-ajuda tourId="solicitacoes-lista" [passos]="passosTour" [pronto]="!carregando()" />
        </div>
      </header>

      <div class="toolbar" data-tour="solic-busca">
        <div class="an-field an-field--grow">
          <label class="an-field-label" for="busca">{{ 'solicitacoes.buscar' | transloco }}</label>
          <div class="an-input-wrap">
            <app-icon name="search" />
            <input id="busca" class="an-input" type="search" [value]="busca()"
                   [placeholder]="'solicitacoes.buscarDica' | transloco" (input)="aoDigitar($any($event.target).value)" />
          </div>
        </div>
      </div>
      <div class="an-tabs" data-tour="solic-filtros" role="group" [attr.aria-label]="'solicitacoes.filtroStatus' | transloco">
        @for (opcao of situacoes; track opcao) {
          <button type="button" class="an-tab" [attr.aria-pressed]="situacao() === opcao" (click)="aoMudarSituacao(opcao)">
            {{ 'solicitacoes.filtros.' + opcao | transloco }}
          </button>
        }
      </div>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      <div class="an-card an-card-flush an-table-wrap" data-tour="solic-tabela">
        @if (resultado(); as page) {
          @if (page.itens.length === 0) {
            <div class="empty-state">
              <span class="empty-state__icon"><app-icon name="inbox" [size]="28" /></span>
              <h3>{{ (temFiltro() ? 'solicitacoes.nenhumaComFiltro' : 'solicitacoes.vazio') | transloco }}</h3>
              @if (!temFiltro()) {
                <a class="an-btn an-btn-md an-btn-primary" routerLink="/solicitacoes/nova"><app-icon name="add" />{{ 'solicitacoes.nova' | transloco }}</a>
              }
            </div>
          } @else {
            <table class="an-table an-table--stack">
              <thead>
                <tr>
                  <th>{{ 'solicitacoes.colTitulo' | transloco }}</th>
                  <th>{{ 'solicitacoes.colPrazo' | transloco }}</th>
                  <th>{{ 'solicitacoes.colProgresso' | transloco }}</th>
                  <th>{{ 'solicitacoes.colStatus' | transloco }}</th>
                </tr>
              </thead>
              <tbody>
                @for (item of page.itens; track item.id) {
                  <tr>
                    <td>
                      <span class="cell-person">
                        <span class="avatar avatar--sm" aria-hidden="true">{{ iniciais(item.clienteNome) }}</span>
                        <span class="row__main">
                          <a [routerLink]="['/solicitacoes', item.id]">{{ item.titulo }}</a>
                          <span class="row__sub">{{ item.clienteNome }}</span>
                        </span>
                      </span>
                    </td>
                    <td [attr.data-label]="'solicitacoes.colPrazo' | transloco">{{ item.prazo | date: 'dd/MM/yyyy' }}</td>
                    <td [attr.data-label]="'solicitacoes.colProgresso' | transloco">
                      <span class="cell-progress">
                        <span class="an-progress" [class.an-progress-success]="item.obrigatoriosTotal > 0 && item.obrigatoriosConcluidos === item.obrigatoriosTotal">
                          <span class="an-progress-track" role="progressbar" [attr.aria-label]="'solicitacao.obrigatoriosProntos' | transloco"
                                aria-valuemin="0" [attr.aria-valuemax]="item.obrigatoriosTotal" [attr.aria-valuenow]="item.obrigatoriosConcluidos">
                            <span class="an-progress-fill" [style.width.%]="percentual(item)"></span>
                          </span>
                        </span>
                        <span class="text-sm text-muted">{{ item.obrigatoriosConcluidos }}/{{ item.obrigatoriosTotal }}</span>
                      </span>
                    </td>
                    <td>
                      <span class="badge-list">
                        @if (item.parada) {
                          <span class="an-badge an-badge-dotted an-badge-neutral" data-parada>{{ 'solicitacoes.status.PARADA' | transloco }}</span>
                        } @else if (item.atrasada) {
                          <span class="an-badge an-badge-dotted an-badge-danger">{{ 'solicitacoes.status.ATRASADA' | transloco }}</span>
                        }
                        <span [class]="'an-badge an-badge-dotted ' + classe(item)">{{ 'solicitacoes.status.' + item.status | transloco }}</span>
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        } @else if (carregando()) {
          <p class="empty">{{ 'comum.carregando' | transloco }}</p>
        }
      </div>

      @if (resultado(); as page) {
        @if (page.total > page.tamanho) {
          <div class="pager">
            <span class="text-sm text-muted">
              {{ 'comum.mostrando' | transloco: { de: primeiro(), ate: ultimo(), total: page.total } }}
            </span>
            <div class="actions">
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="page.pagina === 0" (click)="irPara(page.pagina - 1)">
                {{ 'comum.anterior' | transloco }}
              </button>
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ultimo() >= page.total" (click)="irPara(page.pagina + 1)">
                {{ 'comum.proxima' | transloco }}
              </button>
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class RequestsListPage implements OnInit {
  private readonly api = inject(RequestsApi);

  protected readonly passosTour = PASSOS_TOUR;
  protected readonly situacoes = ['TODAS', 'ATRASADAS', 'PARADAS', 'VENCEM_HOJE', 'PARA_REVISAR', 'EM_ANDAMENTO', 'ENCERRADAS'];
  /** Abre já filtrada quando vem de um atalho (por exemplo, o cartão "Paradas" do painel). */
  protected readonly situacao = signal(RequestsListPage.situacaoInicial(inject(ActivatedRoute)));
  protected readonly busca = signal('');
  protected readonly temFiltro = computed(() => this.situacao() !== 'TODAS' || this.busca() !== '');
  private timer: ReturnType<typeof setTimeout> | undefined;
  protected readonly pagina = signal(0);
  protected readonly resultado = signal<Pagina<ResumoSolicitacao> | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly primeiro = computed(() => (this.resultado() ? this.resultado()!.pagina * this.resultado()!.tamanho + 1 : 0));
  protected readonly ultimo = computed(() =>
    this.resultado() ? Math.min(this.resultado()!.total, (this.resultado()!.pagina + 1) * this.resultado()!.tamanho) : 0,
  );

  ngOnInit(): Promise<void> {
    return this.carregar();
  }

  private static situacaoInicial(route: ActivatedRoute): string {
    const pedida = route.snapshot.queryParamMap.get('situacao') ?? '';
    return RequestsListPage.SITUACOES.includes(pedida) ? pedida : 'TODAS';
  }

  private static readonly SITUACOES = ['ATRASADAS', 'PARADAS', 'VENCEM_HOJE', 'PARA_REVISAR', 'EM_ANDAMENTO', 'ENCERRADAS'];

  protected iniciais(nome: string): string {
    return iniciais(nome);
  }

  protected percentual(item: ResumoSolicitacao): number {
    return item.obrigatoriosTotal > 0 ? Math.round((item.obrigatoriosConcluidos / item.obrigatoriosTotal) * 100) : 0;
  }

  protected classe(item: ResumoSolicitacao): string {
    return classeStatusSolicitacao(item.status);
  }

  protected aoMudarSituacao(value: string): void {
    this.situacao.set(value);
    this.pagina.set(0);
    void this.carregar();
  }

  protected aoDigitar(value: string): void {
    this.busca.set(value.trim());
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.pagina.set(0);
      void this.carregar();
    }, 300);
  }

  protected irPara(page: number): void {
    this.pagina.set(page);
    void this.carregar();
  }

  private async carregar(): Promise<void> {
    this.erro.set('');
    try {
      this.resultado.set(await this.api.list({
          situacao: this.situacao() === 'TODAS' ? '' : this.situacao(),
          busca: this.busca(),
          pagina: this.pagina(),
        }));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregando.set(false);
    }
  }
}
