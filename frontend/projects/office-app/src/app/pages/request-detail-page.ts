import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { EventoSolicitacao, ItemSolicitacao, RequestsApi, Solicitacao, SolicitacaoComLink } from '../core/api';
import { classeStatusItem, classeStatusSolicitacao } from '../shared/status';

/** Acompanhamento de uma solicitação: andamento dos itens, trilha de eventos e controle do link. */
@Component({
  selector: 'app-request-detail-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, CurrencyPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @if (erro()) {
        <p class="alert alert--erro" role="alert">{{ erro() }}</p>
      }
      @if (solicitacao(); as s) {
        <header class="page-header">
          <div class="page-header__text">
            <a routerLink="/solicitacoes" class="back-link"><app-icon name="arrow-left" [size]="16" />{{ 'solicitacao.voltar' | transloco }}</a>
            <h1>{{ s.titulo }}</h1>
            <p class="meta">
              <span><app-icon name="briefcase" [size]="16" /><a [routerLink]="['/clientes', s.clienteId]">{{ s.clienteNome }}</a></span>
              <span><app-icon name="user" [size]="16" />{{ 'solicitacao.contato' | transloco }}: {{ s.contatoNome }}</span>
              <span><app-icon name="calendar-days" [size]="16" />{{ 'solicitacao.prazo' | transloco }}: {{ s.prazo | date: 'dd/MM/yyyy' }}</span>
            </p>
          </div>
          <span [class]="'pill ' + classeSolicitacao()">{{ 'solicitacoes.status.' + s.status | transloco }}</span>
        </header>

        <div class="grid-2">
          <div class="card stack">
            <div class="card-title">
              <h2>{{ 'solicitacao.andamento' | transloco }}</h2>
              <span class="text-muted">
                <strong>{{ s.progresso.obrigatoriosConcluidos }}/{{ s.progresso.obrigatoriosTotal }}</strong>
                {{ 'solicitacao.obrigatoriosProntos' | transloco }}
              </span>
            </div>
            <div class="segments" role="progressbar" [attr.aria-valuenow]="s.progresso.obrigatoriosConcluidos"
                 aria-valuemin="0" [attr.aria-valuemax]="s.progresso.obrigatoriosTotal">
              @for (feito of segmentos(); track $index) { <span [class.is-done]="feito"></span> }
            </div>
            <p class="text-sm text-muted">
              {{ 'solicitacao.itensTotal' | transloco: { feitos: s.progresso.itensConcluidos, total: s.progresso.itensTotal } }}
            </p>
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
                  <app-icon [name]="copiado() ? 'check' : 'copy'" [size]="15" />{{ (copiado() ? 'comum.copiado' : 'comum.copiar') | transloco }}
                </button>
              </div>
              <p class="text-sm text-muted">{{ 'solicitacaoNova.linkAviso' | transloco }}</p>
            }
            <div class="actions">
              <button class="btn btn--secondary btn--sm" type="button" [disabled]="ocupado()" (click)="renovar()">
                <app-icon name="refresh-cw" [size]="15" />{{ 'solicitacao.gerarNovoLink' | transloco }}
              </button>
              @if (s.linkAtivo) {
                <button class="btn btn--danger btn--sm" type="button" [disabled]="ocupado()" (click)="revogar()">
                  <app-icon name="ban" [size]="15" />{{ 'solicitacao.revogarLink' | transloco }}
                </button>
              }
            </div>
            <p class="text-sm text-muted">{{ 'solicitacao.linkExplicacao' | transloco }}</p>
          </div>
        </div>

        <h2>{{ 'solicitacao.itens' | transloco }}</h2>
        <div class="card card--flush">
          <ul class="rows">
            @for (item of s.itens; track item.id) {
              <li class="row row--top">
                <span class="row__index" aria-hidden="true">{{ item.ordem }}</span>
                <span class="row__main">
                  <span class="row__title">{{ item.titulo }}</span>
                  <span class="item-card__tags">
                    <span>{{ (item.obrigatorio ? 'solicitacao.obrigatorio' : 'solicitacao.opcional') | transloco }}</span>
                    @if (item.sensivel) {
                      <span><app-icon name="lock" [size]="14" />{{ 'solicitacao.sensivel' | transloco }}</span>
                    }
                  </span>
                  @switch (item.tipo) {
                    @case ('TEXTO') {
                      @if (item.respostaTexto) {
                        <span class="note note--muted"><app-icon name="file-text" [size]="18" /><span>{{ item.respostaTexto }}</span></span>
                      }
                    }
                    @case ('VALOR') {
                      @if (item.respostaValor !== null) {
                        <span class="note note--muted"><app-icon name="file-text" [size]="18" /><span>{{ item.respostaValor | currency: 'BRL' }}</span></span>
                      }
                    }
                    @case ('DATA') {
                      @if (item.respostaData) {
                        <span class="note note--muted"><app-icon name="calendar-days" [size]="18" /><span>{{ item.respostaData | date: 'dd/MM/yyyy' }}</span></span>
                      }
                    }
                    @case ('SIM_NAO') {
                      @if (item.respostaSimNao !== null) {
                        <span class="note note--muted"><app-icon name="check" [size]="18" /><span>{{ (item.respostaSimNao ? 'solicitacao.sim' : 'solicitacao.nao') | transloco }}</span></span>
                      }
                    }
                  }
                  @if (item.status === 'NAO_SE_APLICA' && item.motivoNaoSeAplica) {
                    <span class="note note--muted"><app-icon name="ban" [size]="18" /><span>“{{ item.motivoNaoSeAplica }}”</span></span>
                  }
                  @if (item.arquivos.length > 0) {
                    <span class="file-list">
                      @for (arquivo of item.arquivos; track arquivo.id) {
                        <span class="file-row">
                          <app-icon name="file-text" [size]="20" />
                          <span class="file-row__name">{{ arquivo.nome }}</span>
                        </span>
                      }
                    </span>
                  }
                </span>
                <span [class]="'pill ' + classeItem(item)">{{ 'solicitacao.statusItem.' + item.status | transloco }}</span>
              </li>
            }
          </ul>
        </div>

        <h2>{{ 'solicitacao.historico' | transloco }}</h2>
        <div class="card">
          <ol class="timeline">
            @for (evento of eventos(); track $index) {
              <li>
                <span [class]="'timeline__dot ' + pontoEvento(evento)"></span>
                <span>
                  {{ 'solicitacao.evento.' + evento.tipo | transloco }}
                  <span class="text-sm text-muted">· {{ (evento.ator === 'CLIENTE' ? 'solicitacao.atorCliente' : 'solicitacao.atorEscritorio') | transloco }}</span>
                </span>
                <span class="timeline__when">{{ evento.criadoEm | date: 'dd/MM HH:mm' }}</span>
              </li>
            }
          </ol>
        </div>
      } @else if (!erro()) {
        <div class="skeleton" style="height: 120px"></div>
        <div class="skeleton" style="height: 180px"></div>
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
  protected readonly segmentos = computed(() => {
    const p = this.solicitacao()?.progresso;
    return p ? Array.from({ length: p.obrigatoriosTotal }, (_, i) => i < p.obrigatoriosConcluidos) : [];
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

  /** Cor do ponto na linha do tempo: verde para o que fecha etapa, azul para envio do cliente, âmbar para link. */
  protected pontoEvento(evento: EventoSolicitacao): string {
    switch (evento.tipo) {
      case 'SOLICITACAO_COMPLETA':
        return 'timeline__dot--ok';
      case 'ARQUIVO_ENVIADO':
      case 'RESPOSTA_ENVIADA':
        return 'timeline__dot--info';
      case 'LINK_RENOVADO':
      case 'LINK_REVOGADO':
        return 'timeline__dot--warn';
      default:
        return '';
    }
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
