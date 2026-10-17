import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ItemSolicitacao, RequestsApi, Solicitacao, SolicitacaoComLink } from '../core/api';
import { classeStatusItem, classeStatusSolicitacao } from '../shared/status';

/** Acompanhamento de uma solicitação: andamento dos itens, trilha de eventos e controle do link. */
@Component({
  selector: 'app-request-detail-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @if (erro()) {
        <p class="alert alert--erro" role="alert">{{ erro() }}</p>
      }
      @if (solicitacao(); as s) {
        <header class="page-header">
          <div class="page-header__text">
            <a routerLink="/solicitacoes" class="text-sm">← {{ 'solicitacao.voltar' | transloco }}</a>
            <h1>{{ s.titulo }}</h1>
            <p class="text-muted">
              <a [routerLink]="['/clientes', s.clienteId]">{{ s.clienteNome }}</a>
              · {{ 'solicitacao.contato' | transloco }}: {{ s.contatoNome }}
              · {{ 'solicitacao.prazo' | transloco }}: {{ s.prazo | date: 'dd/MM/yyyy' }}
            </p>
          </div>
          <span [class]="'pill ' + classeSolicitacao()">{{ 'solicitacoes.status.' + s.status | transloco }}</span>
        </header>

        <div class="card stack">
          <p>
            <strong>{{ s.progresso.obrigatoriosConcluidos }}/{{ s.progresso.obrigatoriosTotal }}</strong>
            {{ 'solicitacao.obrigatoriosProntos' | transloco }}
          </p>
          <div class="progress" role="progressbar" [attr.aria-valuenow]="s.progresso.obrigatoriosConcluidos"
               aria-valuemin="0" [attr.aria-valuemax]="s.progresso.obrigatoriosTotal">
            <span [style.width.%]="percentual()"></span>
          </div>
        </div>

        <div class="card stack">
          <div class="card-title">
            <h2>{{ 'solicitacao.linkTitulo' | transloco }}</h2>
            <span [class]="'pill ' + (s.linkAtivo ? 'pill--aceito' : '')">
              {{ (s.linkAtivo ? 'solicitacao.linkAtivo' : 'solicitacao.linkInativo') | transloco }}
            </span>
          </div>
          @if (s.linkAtivo && s.linkExpiraEm) {
            <p class="text-sm text-muted">{{ 'solicitacao.linkExpira' | transloco: { data: (s.linkExpiraEm | date: 'dd/MM/yyyy') } }}</p>
          }
          @if (novoLink(); as nl) {
            <div class="copy-box">
              <code>{{ nl.link }}</code>
              <button class="btn btn--secondary btn--sm" type="button" (click)="copiar(nl.link)">
                {{ (copiado() ? 'comum.copiado' : 'comum.copiar') | transloco }}
              </button>
            </div>
            <p class="text-sm text-muted">{{ 'solicitacaoNova.linkAviso' | transloco }}</p>
          }
          <div class="actions">
            <button class="btn btn--secondary btn--sm" type="button" [disabled]="ocupado()" (click)="renovar()">
              {{ 'solicitacao.gerarNovoLink' | transloco }}
            </button>
            @if (s.linkAtivo) {
              <button class="btn btn--danger btn--sm" type="button" [disabled]="ocupado()" (click)="revogar()">
                {{ 'solicitacao.revogarLink' | transloco }}
              </button>
            }
          </div>
          <p class="text-sm text-muted">{{ 'solicitacao.linkExplicacao' | transloco }}</p>
        </div>

        <h2>{{ 'solicitacao.itens' | transloco }}</h2>
        <div class="stack">
          @for (item of s.itens; track item.id) {
            <article class="item-card">
              <div class="item-card__bar">
                <h3>{{ item.titulo }}</h3>
                <span [class]="'pill ' + classeItem(item)">{{ 'solicitacao.statusItem.' + item.status | transloco }}</span>
              </div>
              <p class="text-sm text-muted">
                {{ (item.obrigatorio ? 'solicitacao.obrigatorio' : 'solicitacao.opcional') | transloco }}
                @if (item.sensivel) {
                  · {{ 'solicitacao.sensivel' | transloco }}
                }
              </p>
              @switch (item.tipo) {
                @case ('TEXTO') {
                  @if (item.respostaTexto) {
                    <p>{{ item.respostaTexto }}</p>
                  }
                }
                @case ('VALOR') {
                  @if (item.respostaValor !== null) {
                    <p>{{ item.respostaValor | currency: 'BRL' }}</p>
                  }
                }
                @case ('DATA') {
                  @if (item.respostaData) {
                    <p>{{ item.respostaData | date: 'dd/MM/yyyy' }}</p>
                  }
                }
                @case ('SIM_NAO') {
                  @if (item.respostaSimNao !== null) {
                    <p>{{ (item.respostaSimNao ? 'solicitacao.sim' : 'solicitacao.nao') | transloco }}</p>
                  }
                }
              }
              @if (item.status === 'NAO_SE_APLICA' && item.motivoNaoSeAplica) {
                <p class="text-sm text-muted">“{{ item.motivoNaoSeAplica }}”</p>
              }
              @if (item.arquivos.length > 0) {
                <ul class="file-list">
                  @for (arquivo of item.arquivos; track arquivo.id) {
                    <li class="file-row"><span class="file-row__name">{{ arquivo.nome }}</span></li>
                  }
                </ul>
              }
            </article>
          }
        </div>

        <h2>{{ 'solicitacao.historico' | transloco }}</h2>
        <div class="table-wrap">
          <table class="table">
            <tbody>
              @for (evento of eventos(); track $index) {
                <tr>
                  <td class="text-sm text-muted">{{ evento.criadoEm | date: 'dd/MM/yyyy HH:mm' }}</td>
                  <td>{{ 'solicitacao.evento.' + evento.tipo | transloco }}</td>
                  <td class="text-sm text-muted">{{ (evento.ator === 'CLIENTE' ? 'solicitacao.atorCliente' : 'solicitacao.atorEscritorio') | transloco }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (!erro()) {
        <p class="empty">{{ 'comum.carregando' | transloco }}</p>
      }
    </section>
  `,
})
export class RequestDetailPage implements OnInit {
  private readonly api = inject(RequestsApi);
  private readonly route = inject(ActivatedRoute);

  protected readonly solicitacao = signal<Solicitacao | null>(null);
  protected readonly novoLink = signal<SolicitacaoComLink | null>(null);
  protected readonly erro = signal('');
  protected readonly ocupado = signal(false);
  protected readonly copiado = signal(false);

  protected readonly classeSolicitacao = computed(() => {
    const s = this.solicitacao();
    return s ? classeStatusSolicitacao(s.status) : '';
  });
  protected readonly percentual = computed(() => {
    const p = this.solicitacao()?.progresso;
    return p && p.obrigatoriosTotal > 0 ? Math.round((p.obrigatoriosConcluidos / p.obrigatoriosTotal) * 100) : 0;
  });
  protected readonly eventos = computed(() => [...(this.solicitacao()?.eventos ?? [])].reverse());

  async ngOnInit(): Promise<void> {
    try {
      this.solicitacao.set(await this.api.get(this.route.snapshot.paramMap.get('id')!));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected classeItem(item: ItemSolicitacao): string {
    return classeStatusItem(item.status);
  }

  protected async renovar(): Promise<void> {
    await this.executar(async () => {
      const resultado = await this.api.renewLink(this.solicitacao()!.id);
      this.novoLink.set(resultado);
      this.copiado.set(false);
      this.solicitacao.set(resultado.solicitacao);
    });
  }

  protected async revogar(): Promise<void> {
    await this.executar(async () => {
      this.novoLink.set(null);
      this.solicitacao.set(await this.api.revokeLink(this.solicitacao()!.id));
    });
  }

  protected async copiar(link: string): Promise<void> {
    await navigator.clipboard.writeText(link);
    this.copiado.set(true);
  }

  private async executar(acao: () => Promise<void>): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    try {
      await acao();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }
}
