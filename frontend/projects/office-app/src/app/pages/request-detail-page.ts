import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ArquivoSolicitacao, EventoSolicitacao, ItemSolicitacao, RequestsApi, Solicitacao, SolicitacaoComLink } from '../core/api';
import { formatarTamanho, nomeCurto, podeVisualizar, rotuloTipo } from '../shared/arquivo';
import { Dialog } from '../shared/dialog';
import { classeStatusItem, classeStatusSolicitacao } from '../shared/status';

type Janela = 'novoLink' | 'revogar' | 'historico';

/** O arquivo aberto no visualizador: a lista do item (para ir e voltar), qual deles e o link temporário de visualização. */
interface Visualizacao {
  item: string;
  arquivos: ArquivoSolicitacao[];
  indice: number;
  url: string | null;
  carregando: boolean;
  erro: string;
}

/**
 * Acompanhamento e revisão de uma solicitação. De cima para baixo: cabeçalho (com o botão do histórico), andamento e link e,
 * bem separada, a seção dos itens, com a conferência de cada um. O histórico, a confirmação de novo link e o visualizador de
 * arquivo abrem em janelas, para não ocupar a tela o tempo todo.
 */
@Component({
  selector: 'app-request-detail-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, CurrencyPipe, Icon, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }
      @if (solicitacao(); as s) {
        <header class="page-header page-header--split">
          <div class="page-header__text">
            <a routerLink="/solicitacoes" class="back-link"><app-icon name="arrow_back" [size]="16" />{{ 'solicitacao.voltar' | transloco }}</a>
            <h1>{{ s.titulo }}</h1>
            <p class="meta">
              <span><app-icon name="work" [size]="16" /><a [routerLink]="['/clientes', s.clienteId]">{{ s.clienteNome }}</a></span>
              <span><app-icon name="person" [size]="16" />{{ 'solicitacao.contato' | transloco }}: {{ s.contatoNome }}</span>
              <span><app-icon name="calendar_month" [size]="16" />{{ 'solicitacao.prazo' | transloco }}: {{ s.prazo | date: 'dd/MM/yyyy' }}</span>
            </p>
          </div>
          <div class="header-side">
            <span class="badge-list">
              @if (s.atrasada) {
                <span class="an-badge an-badge-dotted an-badge-danger">{{ 'solicitacoes.status.ATRASADA' | transloco }}</span>
              }
              <span [class]="'an-badge an-badge-dotted ' + classeSolicitacao()">{{ 'solicitacoes.status.' + s.status | transloco }}</span>
            </span>
            <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="abrirHistorico()">
              <app-icon name="history" [size]="18" />{{ 'solicitacao.historico' | transloco }}
            </button>
          </div>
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
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="dialogo.set('novoLink')">
                  <app-icon name="refresh" [size]="15" />{{ 'solicitacao.gerarNovoLink' | transloco }}
                </button>
                @if (s.linkAtivo) {
                  <button class="an-btn an-btn-sm an-btn-danger" type="button" [disabled]="ocupado()" (click)="dialogo.set('revogar')">
                    <app-icon name="block" [size]="15" />{{ 'solicitacao.revogarLink' | transloco }}
                  </button>
                }
              </div>
              <p class="text-sm text-muted">{{ 'solicitacao.linkExplicacao' | transloco }}</p>
            }
          </div>
        </div>

        <section class="an-card an-card-flush req-items" aria-labelledby="titulo-itens">
          <header class="req-items__head">
            <div class="req-items__title">
              <h2 id="titulo-itens">{{ 'solicitacao.itensTitulo' | transloco }}</h2>
              <p class="text-sm text-muted">
                {{ 'solicitacao.itensResumo' | transloco: { feitos: s.progresso.itensConcluidos, total: s.progresso.itensTotal } }}
                @if (paraRevisar() > 0) {
                  · <strong class="text-info">{{ 'solicitacao.paraRevisar' | transloco: { n: paraRevisar() } }}</strong>
                }
              </p>
            </div>
            @if (!encerrada()) {
              <div class="req-items__actions">
                @if (temEnviados()) {
                  <button class="an-btn an-btn-md an-btn-success" type="button" [disabled]="ocupado()" (click)="aceitarTodos()">
                    <app-icon name="checklist" [size]="18" />{{ 'solicitacao.aceitarTodos' | transloco }}
                  </button>
                }
                <button class="an-btn an-btn-lg an-btn-primary req-items__conclude" type="button" [disabled]="ocupado() || !podeConcluir()" (click)="concluir()"
                        [attr.title]="(podeConcluir() ? '' : 'solicitacao.concluirDica') | transloco">
                  <app-icon name="check_circle" [size]="20" />{{ 'solicitacao.concluir' | transloco }}
                </button>
              </div>
            }
          </header>

          <ul class="req-items__list">
            @for (item of s.itens; track item.id) {
              <li class="req-item" [class.req-item--ok]="item.status === 'ACEITO'" [class.req-item--fix]="item.status === 'CORRECAO_PEDIDA'">
                <div class="req-item__head">
                  <span class="row__index" aria-hidden="true">{{ item.ordem }}</span>
                  <div class="req-item__title">
                    <span class="row__title">{{ item.titulo }}</span>
                    <span class="item-card__tags">
                      <span>{{ (item.obrigatorio ? 'solicitacao.obrigatorio' : 'solicitacao.opcional') | transloco }}</span>
                      @if (item.sensivel) {
                        <span><app-icon name="lock" [size]="14" />{{ 'solicitacao.sensivel' | transloco }}</span>
                      }
                    </span>
                  </div>
                  <span [class]="'an-badge an-badge-dotted ' + classeItem(item)">{{ 'solicitacao.statusItem.' + item.status | transloco }}</span>
                </div>

                @if (temConteudo(item)) {
                  <div class="req-item__body">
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
                      <ul class="req-files">
                        @for (arquivo of item.arquivos; track arquivo.id; let i = $index) {
                          <li class="req-file">
                            <span class="req-file__kind" aria-hidden="true">{{ rotulo(arquivo) }}</span>
                            <span class="req-file__name" [attr.title]="arquivo.nome">
                              <strong>{{ curto(arquivo.nome) }}</strong>
                              <span class="req-file__meta">
                                {{ tamanho(arquivo) }}
                                @if (arquivo.enviadoEm) {
                                  · {{ 'solicitacao.enviadoEm' | transloco: { data: (arquivo.enviadoEm | date: 'dd/MM HH:mm') } }}
                                }
                                @if (arquivo.duplicadoDeItem) {
                                  · {{ 'solicitacao.mesmoArquivo' | transloco: { item: arquivo.duplicadoDeItem } }}
                                }
                              </span>
                            </span>
                            <span class="req-file__actions">
                              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="visualizar(item, i)">
                                <app-icon name="visibility" [size]="16" />{{ 'solicitacao.visualizar' | transloco }}
                              </button>
                              <button class="an-btn an-btn-sm an-btn-ghost" type="button" [disabled]="ocupado()" (click)="baixar(arquivo)"
                                      [attr.aria-label]="('solicitacao.baixar' | transloco) + ': ' + arquivo.nome">
                                <app-icon name="download" [size]="16" />{{ 'solicitacao.baixar' | transloco }}
                              </button>
                            </span>
                          </li>
                        }
                      </ul>
                    }
                  </div>
                }

                @if (!encerrada()) {
                  @if (podeDecidir(item)) {
                    <div class="req-item__foot">
                      <span class="req-item__hint">
                        <app-icon [name]="item.status === 'ENVIADO' ? 'schedule' : 'block'" [size]="16" />
                        {{ (item.status === 'ENVIADO' ? 'solicitacao.aguardandoConferencia' : 'solicitacao.clienteNaoSeAplica') | transloco }}
                      </span>
                      <span class="req-item__buttons">
                        <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="abrirCorrecao(item)">
                          <app-icon name="edit" [size]="16" />{{ 'solicitacao.pedirCorrecao' | transloco }}
                        </button>
                        <button class="an-btn an-btn-md an-btn-success" type="button" [disabled]="ocupado()" (click)="aceitar(item)">
                          <app-icon name="check" [size]="16" />{{ 'solicitacao.aceitar' | transloco }}
                        </button>
                      </span>
                    </div>
                  }
                  @if (item.status === 'ACEITO') {
                    <div class="req-item__foot">
                      <span class="req-item__hint req-item__hint--ok"><app-icon name="check_circle" [size]="16" />{{ 'solicitacao.itemAceito' | transloco }}</span>
                      <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="ocupado()" (click)="reabrir(item)">
                        <app-icon name="undo" [size]="16" />{{ 'solicitacao.desfazerAceite' | transloco }}
                      </button>
                    </div>
                  }
                  @if (item.status === 'CORRECAO_PEDIDA') {
                    <div class="req-item__foot">
                      <span class="req-item__hint req-item__hint--fix"><app-icon name="schedule" [size]="16" />{{ 'solicitacao.aguardandoCliente' | transloco }}</span>
                    </div>
                  }
                  @if (corrigindo() === item.id) {
                    <div class="req-item__fix">
                      <label class="an-field-label" [for]="'motivo-' + item.id">{{ 'solicitacao.oQueCorrigir' | transloco }}</label>
                      <input #motivo class="an-input" [id]="'motivo-' + item.id" maxlength="300" [placeholder]="'solicitacao.motivoDica' | transloco" />
                      <span class="req-item__buttons">
                        <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="corrigindo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                        <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado()" (click)="pedirCorrecao(item, motivo.value)">
                          {{ 'solicitacao.enviarPedido' | transloco }}
                        </button>
                      </span>
                    </div>
                  }
                }
              </li>
            }
          </ul>
        </section>

        @switch (dialogo()) {
          @case ('novoLink') {
            <app-dialog [title]="'solicitacao.novoLinkTitulo' | transloco" (closed)="dialogo.set(null)">
              @if (s.linkAtivo) {
                <p class="an-alert an-alert-warning" role="alert">{{ 'solicitacao.novoLinkAviso' | transloco }}</p>
              } @else {
                <p>{{ 'solicitacao.novoLinkSemAtivo' | transloco }}</p>
              }
              <div dialogActions>
                <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="dialogo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado()" (click)="renovar()">
                  <app-icon name="refresh" [size]="16" />{{ 'solicitacao.novoLinkConfirmar' | transloco }}
                </button>
              </div>
            </app-dialog>
          }
          @case ('revogar') {
            <app-dialog [title]="'solicitacao.revogarTitulo' | transloco" (closed)="dialogo.set(null)">
              <p class="an-alert an-alert-warning" role="alert">{{ 'solicitacao.revogarAviso' | transloco }}</p>
              <div dialogActions>
                <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="dialogo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                <button class="an-btn an-btn-md an-btn-danger" type="button" [disabled]="ocupado()" (click)="revogar()">
                  <app-icon name="block" [size]="16" />{{ 'solicitacao.revogarConfirmar' | transloco }}
                </button>
              </div>
            </app-dialog>
          }
          @case ('historico') {
            <app-dialog variant="drawer" [title]="'solicitacao.historicoTitulo' | transloco" (closed)="dialogo.set(null)">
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
            </app-dialog>
          }
        }

        @if (visualizacao(); as v) {
          <app-dialog variant="wide" [title]="curto(arquivoAberto()!.nome, 60)" (closed)="visualizacao.set(null)">
            <p class="viewer-meta text-sm text-muted">
              {{ v.item }} · {{ rotulo(arquivoAberto()!) }} · {{ tamanho(arquivoAberto()!) }}
              @if (v.arquivos.length > 1) {
                · {{ 'solicitacao.arquivoDe' | transloco: { n: v.indice + 1, total: v.arquivos.length } }}
              }
            </p>
            <div class="viewer">
              @if (v.carregando) {
                <p class="text-muted" role="status">{{ 'solicitacao.carregandoArquivo' | transloco }}</p>
              } @else if (v.erro) {
                <p class="an-alert an-alert-danger" role="alert">{{ v.erro }}</p>
              } @else if (!v.url) {
                <div class="viewer__empty">
                  <app-icon name="description" [size]="40" />
                  <p>{{ 'solicitacao.previewIndisponivel' | transloco }}</p>
                </div>
              } @else if (arquivoAberto()!.tipo === 'application/pdf') {
                <iframe class="viewer__frame" [src]="urlSegura()" [attr.title]="arquivoAberto()!.nome"></iframe>
              } @else {
                <img [src]="v.url" [alt]="arquivoAberto()!.nome" />
              }
            </div>
            <div dialogActions>
              @if (v.arquivos.length > 1) {
                <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="v.indice === 0" (click)="mover(-1)">
                  <app-icon name="chevron_left" [size]="18" />{{ 'comum.anterior' | transloco }}
                </button>
                <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="v.indice === v.arquivos.length - 1" (click)="mover(1)">
                  {{ 'comum.proxima' | transloco }}<app-icon name="chevron_right" [size]="18" />
                </button>
              }
              <span class="dlg__spacer"></span>
              @if (v.url) {
                <a class="an-btn an-btn-md an-btn-secondary" [href]="v.url" target="_blank" rel="noopener">
                  <app-icon name="open_in_new" [size]="16" />{{ 'solicitacao.abrirNovaAba' | transloco }}
                </a>
              }
              <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado()" (click)="baixar(arquivoAberto()!)">
                <app-icon name="download" [size]="16" />{{ 'solicitacao.baixar' | transloco }}
              </button>
            </div>
          </app-dialog>
        }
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
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly solicitacao = signal<Solicitacao | null>(null);
  protected readonly novoLink = signal<SolicitacaoComLink | null>(null);
  protected readonly erro = signal('');
  protected readonly ocupado = signal(false);
  protected readonly copiado = signal(false);
  protected readonly corrigindo = signal<string | null>(null);
  protected readonly dialogo = signal<Janela | null>(null);
  protected readonly visualizacao = signal<Visualizacao | null>(null);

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
  /** Itens que o cliente respondeu e o escritório ainda não conferiu. */
  protected readonly paraRevisar = computed(() => (this.solicitacao()?.itens ?? []).filter((i) => this.podeDecidir(i)).length);
  /** Pronta para concluir: completa e todo item obrigatório aceito (ou "não se aplica"). */
  protected readonly podeConcluir = computed(() => {
    const s = this.solicitacao();
    return (
      !!s &&
      s.status === 'COMPLETA' &&
      s.itens.filter((i) => i.obrigatorio).every((i) => i.status === 'ACEITO' || i.status === 'NAO_SE_APLICA')
    );
  });
  protected readonly arquivoAberto = computed(() => {
    const v = this.visualizacao();
    return v ? v.arquivos[v.indice] : null;
  });
  /** O link vem da nossa própria API (assinado e de curta duração), então pode ser usado como endereço do iframe. */
  protected readonly urlSegura = computed<SafeResourceUrl | null>(() => {
    const url = this.visualizacao()?.url;
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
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

  /** Tem resposta, motivo ou arquivo para mostrar no corpo do item. */
  protected temConteudo(item: ItemSolicitacao): boolean {
    return (
      item.arquivos.length > 0 ||
      !!item.respostaTexto ||
      item.respostaValor !== null ||
      !!item.respostaData ||
      item.respostaSimNao !== null ||
      (item.status === 'NAO_SE_APLICA' && !!item.motivoNaoSeAplica) ||
      (item.status === 'CORRECAO_PEDIDA' && !!item.motivoCorrecao)
    );
  }

  protected tamanho(arquivo: ArquivoSolicitacao): string {
    return formatarTamanho(arquivo.tamanho);
  }

  protected curto(nome: string, max = 34): string {
    return nomeCurto(nome, max);
  }

  protected rotulo(arquivo: ArquivoSolicitacao): string {
    return rotuloTipo(arquivo);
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

  /** Abre o histórico numa janela lateral, já com os eventos mais recentes (ver, baixar e aceitar também entram na trilha). */
  protected async abrirHistorico(): Promise<void> {
    this.dialogo.set('historico');
    try {
      this.solicitacao.set(await this.api.get(this.solicitacao()!.id));
    } catch {
      // segue com o que já estava na tela
    }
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

  // ------------------------------------------------------------------ visualizador

  protected visualizar(item: ItemSolicitacao, indice: number): Promise<void> {
    this.visualizacao.set({ item: item.titulo, arquivos: item.arquivos, indice, url: null, carregando: true, erro: '' });
    return this.carregarVisualizacao();
  }

  protected mover(delta: number): Promise<void> {
    const v = this.visualizacao();
    const indice = v ? v.indice + delta : -1;
    if (!v || indice < 0 || indice >= v.arquivos.length) return Promise.resolve();
    this.visualizacao.set({ ...v, indice, url: null, carregando: true, erro: '' });
    return this.carregarVisualizacao();
  }

  /** Pede o link de visualização do arquivo aberto (cada visualização fica na trilha); tipos sem prévia só mostram o aviso. */
  private async carregarVisualizacao(): Promise<void> {
    const v = this.visualizacao();
    if (!v) return;
    const arquivo = v.arquivos[v.indice];
    if (!podeVisualizar(arquivo.tipo)) {
      this.visualizacao.set({ ...v, carregando: false });
      return;
    }
    try {
      const link = await this.api.viewLink(this.solicitacao()!.id, arquivo.id);
      const atual = this.visualizacao();
      if (atual && atual.indice === v.indice) this.visualizacao.set({ ...atual, url: link.url, carregando: false });
    } catch (error) {
      const atual = this.visualizacao();
      if (atual && atual.indice === v.indice) this.visualizacao.set({ ...atual, carregando: false, erro: (error as ApiError).detail });
    }
  }

  // ------------------------------------------------------------------------ link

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
      // gerar e revogar link confirmam numa janela: ela fecha quando a ação termina (deu certo ou não)
      if (this.dialogo() === 'novoLink' || this.dialogo() === 'revogar') this.dialogo.set(null);
    }
  }
}
