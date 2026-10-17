import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { Pagina, RequestsApi, ResumoSolicitacao } from '../core/api';
import { iniciais } from '../shared/formato';
import { classeStatusSolicitacao } from '../shared/status';

@Component({
  selector: 'app-requests-list-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'solicitacoes.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'solicitacoes.subtitulo' | transloco }}</p>
        </div>
        <div class="actions">
          <a class="btn btn--primary" routerLink="/solicitacoes/nova"><app-icon name="plus" />{{ 'solicitacoes.nova' | transloco }}</a>
        </div>
      </header>

      <div class="toolbar">
        <div class="field field--grow">
          <label class="field__label" for="busca">{{ 'solicitacoes.buscar' | transloco }}</label>
          <div class="input-group">
            <app-icon name="search" />
            <input id="busca" class="field__input" type="search" [value]="busca()"
                   [placeholder]="'solicitacoes.buscarDica' | transloco" (input)="aoDigitar($any($event.target).value)" />
          </div>
        </div>
      </div>
      <div class="chips-filter" role="group" [attr.aria-label]="'solicitacoes.filtroStatus' | transloco">
        @for (opcao of situacoes; track opcao) {
          <button type="button" class="chip-filter" [attr.aria-pressed]="situacao() === opcao" (click)="aoMudarSituacao(opcao)">
            {{ 'solicitacoes.filtros.' + opcao | transloco }}
          </button>
        }
      </div>

      @if (erro()) {
        <p class="alert alert--erro" role="alert">{{ erro() }}</p>
      }

      <div class="table-wrap">
        @if (resultado(); as page) {
          @if (page.itens.length === 0) {
            <div class="empty-state">
              <span class="empty-state__icon"><app-icon name="inbox" [size]="28" /></span>
              <h3>{{ (temFiltro() ? 'solicitacoes.nenhumaComFiltro' : 'solicitacoes.vazio') | transloco }}</h3>
              @if (!temFiltro()) {
                <a class="btn btn--primary" routerLink="/solicitacoes/nova"><app-icon name="plus" />{{ 'solicitacoes.nova' | transloco }}</a>
              }
            </div>
          } @else {
            <table class="table">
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
                    <td>{{ item.prazo | date: 'dd/MM/yyyy' }}</td>
                    <td>
                      <span class="cell-progress" [attr.aria-label]="item.obrigatoriosConcluidos + '/' + item.obrigatoriosTotal">
                        <span class="segments">
                          @for (feito of segmentos(item); track $index) { <span [class.is-done]="feito"></span> }
                        </span>
                        <span class="text-sm text-muted">{{ item.obrigatoriosConcluidos }}/{{ item.obrigatoriosTotal }}</span>
                      </span>
                    </td>
                    <td>
                      <span class="pill-list">
                        @if (item.atrasada) {
                          <span class="pill pill--correcao">{{ 'solicitacoes.status.ATRASADA' | transloco }}</span>
                        }
                        <span [class]="'pill ' + classe(item)">{{ 'solicitacoes.status.' + item.status | transloco }}</span>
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
              <button class="btn btn--secondary btn--sm" type="button" [disabled]="page.pagina === 0" (click)="irPara(page.pagina - 1)">
                {{ 'comum.anterior' | transloco }}
              </button>
              <button class="btn btn--secondary btn--sm" type="button" [disabled]="ultimo() >= page.total" (click)="irPara(page.pagina + 1)">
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

  protected readonly situacoes = ['TODAS', 'ATRASADAS', 'VENCEM_HOJE', 'PARA_REVISAR', 'EM_ANDAMENTO'];
  protected readonly situacao = signal('TODAS');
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

  protected iniciais(nome: string): string {
    return iniciais(nome);
  }

  protected segmentos(item: ResumoSolicitacao): boolean[] {
    return Array.from({ length: item.obrigatoriosTotal }, (_, i) => i < item.obrigatoriosConcluidos);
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
