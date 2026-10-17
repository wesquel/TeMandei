import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { Pagina, RequestsApi, ResumoSolicitacao } from '../core/api';
import { classeStatusSolicitacao } from '../shared/status';

@Component({
  selector: 'app-requests-list-page',
  imports: [RouterLink, TranslocoPipe, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'solicitacoes.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'solicitacoes.subtitulo' | transloco }}</p>
        </div>
        <div class="actions">
          <a class="btn btn--primary" routerLink="/solicitacoes/nova">{{ 'solicitacoes.nova' | transloco }}</a>
        </div>
      </header>

      <div class="toolbar">
        <div class="field">
          <label class="field__label" for="status">{{ 'solicitacoes.filtroStatus' | transloco }}</label>
          <select id="status" class="field__input" (change)="aoMudarStatus($any($event.target).value)">
            <option value="" [selected]="status() === ''">{{ 'solicitacoes.todas' | transloco }}</option>
            @for (opcao of opcoes; track opcao) {
              <option [value]="opcao" [selected]="status() === opcao">{{ 'solicitacoes.status.' + opcao | transloco }}</option>
            }
          </select>
        </div>
      </div>

      @if (erro()) {
        <p class="alert alert--erro" role="alert">{{ erro() }}</p>
      }

      <div class="table-wrap">
        @if (resultado(); as page) {
          @if (page.itens.length === 0) {
            <p class="empty">{{ (status() ? 'solicitacoes.nenhumaComFiltro' : 'solicitacoes.vazio') | transloco }}</p>
          } @else {
            <table class="table">
              <thead>
                <tr>
                  <th>{{ 'solicitacoes.colTitulo' | transloco }}</th>
                  <th>{{ 'solicitacoes.colCliente' | transloco }}</th>
                  <th>{{ 'solicitacoes.colPrazo' | transloco }}</th>
                  <th>{{ 'solicitacoes.colProgresso' | transloco }}</th>
                  <th>{{ 'solicitacoes.colStatus' | transloco }}</th>
                </tr>
              </thead>
              <tbody>
                @for (item of page.itens; track item.id) {
                  <tr>
                    <td><a [routerLink]="['/solicitacoes', item.id]">{{ item.titulo }}</a></td>
                    <td>{{ item.clienteNome }}</td>
                    <td>{{ item.prazo | date: 'dd/MM/yyyy' }}</td>
                    <td>{{ item.obrigatoriosConcluidos }}/{{ item.obrigatoriosTotal }}</td>
                    <td><span [class]="'pill ' + classe(item)">{{ 'solicitacoes.status.' + item.status | transloco }}</span></td>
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

  protected readonly opcoes = ['ABERTA', 'PARCIAL', 'COMPLETA', 'CONCLUIDA'];
  protected readonly status = signal('');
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

  protected classe(item: ResumoSolicitacao): string {
    return classeStatusSolicitacao(item.status);
  }

  protected aoMudarStatus(value: string): void {
    this.status.set(value);
    this.pagina.set(0);
    void this.carregar();
  }

  protected irPara(page: number): void {
    this.pagina.set(page);
    void this.carregar();
  }

  private async carregar(): Promise<void> {
    this.erro.set('');
    try {
      this.resultado.set(await this.api.list({ status: this.status(), pagina: this.pagina() }));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregando.set(false);
    }
  }
}
