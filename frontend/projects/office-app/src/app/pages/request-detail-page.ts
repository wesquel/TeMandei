import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ArquivoSolicitacao, EventoSolicitacao, ItemSolicitacao, RequestsApi, Solicitacao, SolicitacaoComLink } from '../core/api';
import { classeStatusItem, classeStatusSolicitacao } from '../shared/status';

/** Acompanhamento e revisão de uma solicitação: itens, arquivos, trilha de eventos e controle do link. */
@Component({
  selector: 'app-request-detail-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, CurrencyPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }
      @if (solicitacao(); as s) {
        <header class="page-header">
          <div class="page-header__text">
            <a routerLink="/solicitacoes" class="back-link"><app-icon name="arrow_back" [size]="16" />{{ 'solicitacao.voltar' | transloco }}</a>
            <h1>{{ s.titulo }}</h1>
            <p class="meta">
              <span><app-icon name="work" [size]="16" /><a [routerLink]="['/clientes', s.clienteId]">{{ s.clienteNome }}</a></span>
              <span><app-icon name="person" [size]="16" />{{ 'solicitacao.contato' | transloco }}: {{ s.contatoNome }}</span>
              <span><app-icon name="calendar_month" [size]="16" />{{ 'solicitacao.prazo' | transloco }}: {{ s.prazo | date: 'dd/MM/yyyy' }}</span>
            </p>
          </div>
          <span class="badge-list">
            @if (s.atrasada) {
              <span class="an-badge an-badge-dotted an-badge-danger">{{ 'solicitacoes.status.ATRASADA' | transloco }}</span>
            }
            <span [class]="'an-badge an-badge-dotted ' + classeSolicitacao()">{{ 'solicitacoes.status.' + s.status | transloco }}</span>
          </span>
        </header>

        @if (encerrada()) {
          <div class="done-banner done-banner--info" role="status">
            <app-icon name="verified_user" [size]="24" />
            <div><strong>{{ 'solicitacao.concluidaTitulo' | transloco }}</strong>{{ 'solicitacao.concluidaTexto' | transloco }}</div>
          </div>
        }

        <div class="grid-2">
          <div class="an-card stack">
            <div class="card-title">
              <h2>{{ 'solicitacao.andamento' | transloco }}</h2>
              <span class="text-muted">
                <strong>{{ s.progresso.obrigatoriosConcluidos }}/{{ s.progresso.obrigatoriosTotal }}</strong>
                {{ 'solicitacao.obrigatoriosProntos' | transloco }}
              </span>
            </div>
            <div class="an-progress" [class.an-progress-success]="s.progresso.obrigatoriosTotal > 0 && s.progresso.obrigatoriosConcluidos === s.progresso.obrigatoriosTotal">
              <div class="an-progress-track" role="progressbar" [attr.aria-label]="'solicitacao.obrigatoriosProntos' | transloco"
                   aria-valuemin="0" [attr.aria-valuemax]="s.progresso.obrigatoriosTotal" [attr.aria-valuenow]="s.progresso.obrigatoriosConcluidos">
                <div class="an-progress-fill" [style.width.%]="percentual()"></div>
              </div>
            </div>
            <p class="text-sm text-muted">
              {{ 'solicitacao.itensTotal' | transloco: { feitos: s.progresso.itensConcluidos, total: s.progresso.itensTotal } }}
            </p>
          </div>

          <div class="an-card stack">
            <div class="card-title">
              <h2>{{ 'solicitacao.linkTitulo' | transloco }}</h2>
              <span [class]="'an-badge an-badge-dotted ' + (s.linkAtivo ? 'an-badge-success' : 'an-badge-neutral')">
                {{ (s.linkAtivo ? 'solicitacao.linkAtivo' : 'solicitacao.linkInativo') | transloco }}
              </span>
            </div>
            @if (s.linkAtivo && s.linkExpiraEm) {
              <p class="text-sm text-muted">{{ 'solicitacao.linkExpira' | transloco: { data: (s.linkExpiraEm | date: 'dd/MM/yyyy') } }}</p>
            }
            @if (novoLink(); as nl) {
              <div class="copy-box">
                <code>{{ nl.link }}</code>
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="copiar(nl.link)">
                  <app-icon [name]="copiado() ? 'check' : 'content_copy'" [size]="15" />{{ (copiado() ? 'comum.copiado' : 'comum.copiar') | transloco }}
                </button>
              </div>
              <p class="text-sm text-muted">{{ 'solicitacaoNova.linkAviso' | transloco }}</p>
            }
            @if (!encerrada()) {
              <div class="actions">
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="renovar()">
                  <app-icon name="refresh" [size]="15" />{{ 'solicitacao.gerarNovoLink' | transloco }}
                </button>
                @if (s.linkAtivo) {
                  <button class="an-btn an-btn-sm an-btn-danger" type="button" [disabled]="ocupado()" (click)="revogar()">
                    <app-icon name="block" [size]="15" />{{ 'solicitacao.revogarLink' | transloco }}
                  </button>
                }
              </div>
              <p class="text-sm text-muted">{{ 'solicitacao.linkExplicacao' | transloco }}</p>
            }
          </div>
        </div>

        <div class="page-header">
          <h2>{{ 'solicitacao.itens' | transloco }}</h2>
          @if (!encerrada()) {
            <div class="actions">
              @if (temEnviados()) {
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="aceitarTodos()">
                  <app-icon name="checklist" [size]="16" />{{ 'solicitacao.aceitarTodos' | transloco }}
                </button>
              }
              <button class="an-btn an-btn-sm an-btn-primary" type="button" [disabled]="ocupado() || !podeConcluir()" (click)="concluir()"
                      [attr.title]="(podeConcluir() ? '' : 'solicitacao.concluirDica') | transloco">
                <app-icon name="check_circle" [size]="16" />{{ 'solicitacao.concluir' | transloco }}
              </button>
            </div>
          }
        </div>
        <div class="an-card an-card-flush">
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
                        <span class="note note--muted"><app-icon name="description" [size]="18" /><span>{{ item.respostaTexto }}</span></span>
                      }
                    }
                    @case ('VALOR') {
                      @if (item.respostaValor !== null) {
                        <span class="note note--muted"><app-icon name="description" [size]="18" /><span>{{ item.respostaValor | currency: 'BRL' }}</span></span>
                      }
                    }
                    @case ('DATA') {
                      @if (item.respostaData) {
                        <span class="note note--muted"><app-icon name="calendar_month" [size]="18" /><span>{{ item.respostaData | date: 'dd/MM/yyyy' }}</span></span>
                      }
                    }
                    @case ('SIM_NAO') {
                      @if (item.respostaSimNao !== null) {
                        <span class="note note--muted"><app-icon name="check" [size]="18" /><span>{{ (item.respostaSimNao ? 'solicitacao.sim' : 'solicitacao.nao') | transloco }}</span></span>
                      }
                    }
                  }
                  @if (item.status === 'NAO_SE_APLICA' && item.motivoNaoSeAplica) {
                    <span class="note note--muted"><app-icon name="block" [size]="18" /><span>“{{ item.motivoNaoSeAplica }}”</span></span>
                  }
                  @if (item.status === 'CORRECAO_PEDIDA' && item.motivoCorrecao) {
                    <span class="note note--fix">
                      <app-icon name="error" [size]="18" />
                      <span><strong>{{ 'solicitacao.correcaoPedida' | transloco }}</strong> {{ item.motivoCorrecao }}</span>
                    </span>
                  }
                  @if (item.arquivos.length > 0) {
                    <span class="file-list">
                      @for (arquivo of item.arquivos; track arquivo.id) {
                        <span class="file-row">
                          <app-icon name="description" [size]="20" />
                          <span class="file-row__name">
                            {{ arquivo.nome }}
                            <span class="file-row__size">{{ tamanho(arquivo) }}</span>
                            @if (arquivo.duplicadoDeItem) {
                              <span class="file-row__size">{{ 'solicitacao.mesmoArquivo' | transloco: { item: arquivo.duplicadoDeItem } }}</span>
                            }
                          </span>
                          <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="ocupado()" (click)="baixar(arquivo)">
                            <app-icon name="download" [size]="16" />{{ 'solicitacao.baixar' | transloco }}
                          </button>
                        </span>
                      }
                    </span>
                  }
                  @if (!encerrada()) {
                    @if (podeDecidir(item)) {
                      <span class="actions">
                        <button class="an-btn an-btn-sm an-btn-primary" type="button" [disabled]="ocupado()" (click)="aceitar(item)">
                          <app-icon name="check" [size]="15" />{{ 'solicitacao.aceitar' | transloco }}
                        </button>
                        <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="abrirCorrecao(item)">
                          <app-icon name="edit" [size]="15" />{{ 'solicitacao.pedirCorrecao' | transloco }}
                        </button>
                      </span>
                    }
                    @if (item.status === 'ACEITO') {
                      <span class="actions">
                        <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="ocupado()" (click)="reabrir(item)">
                          <app-icon name="undo" [size]="15" />{{ 'solicitacao.desfazerAceite' | transloco }}
                        </button>
                      </span>
                    }
                    @if (corrigindo() === item.id) {
                      <span class="stack-sm">
                        <label class="an-field-label" [for]="'motivo-' + item.id">{{ 'solicitacao.oQueCorrigir' | transloco }}</label>
                        <input #motivo class="an-input an-input-sm" [id]="'motivo-' + item.id" maxlength="300"
                               [placeholder]="'solicitacao.motivoDica' | transloco" />
                        <span class="actions">
                          <button class="an-btn an-btn-sm an-btn-primary" type="button" [disabled]="ocupado()" (click)="pedirCorrecao(item, motivo.value)">
                            {{ 'solicitacao.enviarPedido' | transloco }}
                          </button>
                          <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="corrigindo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                        </span>
                      </span>
                    }
                  }
                </span>
                <span [class]="'an-badge an-badge-dotted ' + classeItem(item)">{{ 'solicitacao.statusItem.' + item.status | transloco }}</span>
              </li>
            }
          </ul>
        </div>

        <h2>{{ 'solicitacao.historico' | transloco }}</h2>
        <div class="an-card">
          <ol class="timeline">
            @for (evento of eventos(); track $index) {
              <li>
                <span [class]="'timeline__dot ' + pontoEvento(evento)"></span>
                <span>
                  {{ 'solicitacao.evento.' + evento.tipo | transloco }}
                  @if (detalhe(evento); as texto) {
                    <span class="text-sm text-muted">· {{ texto }}</span>
                  }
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
  protected readonly corrigindo = signal<string | null>(null);

  protected readonly classeSolicitacao = computed(() => {
    const s = this.solicitacao();
    return s ? classeStatusSolicitacao(s.status) : '';
  });
  protected readonly percentual = computed(() => {
    const p = this.solicitacao()?.progresso;
    return p && p.obrigatoriosTotal > 0 ? Math.round((p.obrigatoriosConcluidos / p.obrigatoriosTotal) * 100) : 0;
  });
  protected readonly eventos = computed(() => [...(this.solicitacao()?.eventos ?? [])].reverse());
  protected readonly encerrada = computed(() => this.solicitacao()?.status === 'CONCLUIDA');
  protected readonly temEnviados = computed(() => (this.solicitacao()?.itens ?? []).some((i) => i.status === 'ENVIADO'));
  /** Pronta para concluir: completa e todo item obrigatório aceito (ou "não se aplica"). */
  protected readonly podeConcluir = computed(() => {
    const s = this.solicitacao();
    return (
      !!s &&
      s.status === 'COMPLETA' &&
      s.itens.filter((i) => i.obrigatorio).every((i) => i.status === 'ACEITO' || i.status === 'NAO_SE_APLICA')
    );
  });

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id')!;
    try {
      this.solicitacao.set(await this.api.get(id));
      // A trilha registra quem abriu a solicitação (no máximo uma vez a cada 10 minutos, no servidor).
      void this.api.markViewed(id).catch(() => undefined);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected classeItem(item: ItemSolicitacao): string {
    return classeStatusItem(item.status);
  }

  protected podeDecidir(item: ItemSolicitacao): boolean {
    return item.status === 'ENVIADO' || item.status === 'NAO_SE_APLICA';
  }

  protected tamanho(arquivo: ArquivoSolicitacao): string {
    const bytes = arquivo.tamanho;
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }

  /** Cor do ponto na linha do tempo: verde para o que fecha etapa, azul para envio do cliente, âmbar para alertas. */
  protected pontoEvento(evento: EventoSolicitacao): string {
    switch (evento.tipo) {
      case 'SOLICITACAO_COMPLETA':
      case 'ITEM_ACEITO':
      case 'ITENS_ACEITOS':
      case 'CONCLUIDA':
        return 'timeline__dot--ok';
      case 'ARQUIVO_ENVIADO':
      case 'RESPOSTA_ENVIADA':
        return 'timeline__dot--info';
      case 'LINK_RENOVADO':
      case 'LINK_REVOGADO':
      case 'CORRECAO_PEDIDA':
      case 'ARQUIVO_REJEITADO':
        return 'timeline__dot--warn';
      default:
        return '';
    }
  }

  /** Complemento do evento: o item, o arquivo ou o motivo. */
  protected detalhe(evento: EventoSolicitacao): string {
    const d = evento.detalhes;
    const texto = (d['motivo'] && evento.tipo === 'CORRECAO_PEDIDA' ? d['motivo'] : (d['titulo'] ?? d['nome'])) as string | undefined;
    return typeof texto === 'string' ? texto : '';
  }

  protected abrirCorrecao(item: ItemSolicitacao): void {
    this.corrigindo.set(item.id);
  }

  protected aceitar(item: ItemSolicitacao): Promise<void> {
    return this.executar(async () => this.solicitacao.set(await this.api.acceptItem(this.solicitacao()!.id, item.id)));
  }

  protected reabrir(item: ItemSolicitacao): Promise<void> {
    return this.executar(async () => this.solicitacao.set(await this.api.reopenItem(this.solicitacao()!.id, item.id)));
  }

  protected pedirCorrecao(item: ItemSolicitacao, motivo: string): Promise<void> {
    return this.executar(async () => {
      this.solicitacao.set(await this.api.requestCorrection(this.solicitacao()!.id, item.id, motivo));
      this.corrigindo.set(null);
    });
  }

  protected aceitarTodos(): Promise<void> {
    return this.executar(async () => this.solicitacao.set(await this.api.acceptAll(this.solicitacao()!.id)));
  }

  protected concluir(): Promise<void> {
    return this.executar(async () => this.solicitacao.set(await this.api.conclude(this.solicitacao()!.id)));
  }

  /** Pede um link de 2 minutos (fica registrado na trilha) e baixa o arquivo, sempre como anexo. */
  protected baixar(arquivo: ArquivoSolicitacao): Promise<void> {
    return this.executar(async () => {
      const link = await this.api.downloadLink(this.solicitacao()!.id, arquivo.id);
      window.location.assign(link.url);
      this.solicitacao.set(await this.api.get(this.solicitacao()!.id));
    });
  }

  protected renovar(): Promise<void> {
    return this.executar(async () => {
      const resultado = await this.api.renewLink(this.solicitacao()!.id);
      this.novoLink.set(resultado);
      this.copiado.set(false);
      this.solicitacao.set(resultado.solicitacao);
    });
  }

  protected revogar(): Promise<void> {
    return this.executar(async () => {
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
