import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import {
  ArquivoSolicitacao,
  ClientsApi,
  Contato,
  EventoSolicitacao,
  ItemSolicitacao,
  Lembrete,
  RequestsApi,
  Solicitacao,
  SolicitacaoComLink,
} from '../core/api';
import { categoriaArquivo, formatarTamanho, nomeCurto, podeVisualizar, rotuloTipo } from '../shared/arquivo';
import { Dialog } from '../shared/dialog';
import { diasEntre } from '../shared/formato';
import { rotuloPasso } from '../shared/lembretes';
import { formatarTelefone } from '../shared/phone';
import { ReminderCalendar } from '../shared/reminder-calendar';
import { dataBr, isoDe, prazoPermitido, somarDias } from '../shared/prazo';
import { classeStatusItem, classeStatusLembrete, classeStatusSolicitacao } from '../shared/status';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/**
 * Passo a passo de uma solicitação (abre sozinho no primeiro acesso e pelo botão de ajuda). O passo dos lembretes só entra quando a
 * solicitação tem lembretes (ver `passosTour`).
 */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="solic-acoes"]', titulo: 'tour.solicitacao.acoes.titulo', texto: 'tour.solicitacao.acoes.texto' },
  { alvo: '[data-tour="solic-andamento"]', titulo: 'tour.solicitacao.andamento.titulo', texto: 'tour.solicitacao.andamento.texto' },
  { alvo: '[data-tour="solic-link"]', titulo: 'tour.solicitacao.link.titulo', texto: 'tour.solicitacao.link.texto' },
  { alvo: '[data-tour="solic-lembretes"]', titulo: 'tour.solicitacao.lembretes.titulo', texto: 'tour.solicitacao.lembretes.texto' },
  { alvo: '[data-tour="solic-itens"]', titulo: 'tour.solicitacao.itens.titulo', texto: 'tour.solicitacao.itens.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

type Janela = 'novoLink' | 'revogar' | 'historico' | 'avisar' | 'prazo' | 'encerrar' | 'reabrir';

/** Quanto o prazo pode avançar a partir de hoje (o servidor também confere). */
const PRAZO_MAXIMO_DIAS = 365;

/** O arquivo aberto no visualizador: a lista do item (para ir e voltar), qual deles e o link temporário de visualização. */
interface Visualizacao {
  item: string;
  arquivos: ArquivoSolicitacao[];
  indice: number;
  url: string | null;
  carregando: boolean;
  erro: string;
}

/** Aviso ao cliente em preparo: sobre um item (ou sobre tudo o que falta, sem item) e se a mensagem leva o link. */
interface Aviso {
  itemId: string | null;
  intro: string;
  incluirLink: boolean;
  enviando: boolean;
  erro: string;
}

/**
 * Acompanhamento e revisão de uma solicitação. De cima para baixo: cabeçalho (com o botão do histórico), andamento e link e,
 * bem separada, a seção dos itens: cada item é um acordeão (os já aceitos começam fechados) com a conferência dele. Opcionais
 * que ficaram de fora do pedido aparecem numa lista à parte para o escritório solicitar. O histórico, os avisos, a confirmação
 * de novo link e o visualizador de arquivo abrem em janelas, para não ocupar a tela o tempo todo.
 */
@Component({
  selector: 'app-request-detail-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, CurrencyPipe, Icon, Dialog, ReminderCalendar, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }
      @if (sucesso()) {
        <p class="an-alert an-alert-success" role="status">{{ sucesso() }}</p>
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
            <div class="actions">
            <span class="badge-list">
              @if (s.parada) {
                <span class="an-badge an-badge-dotted an-badge-neutral" data-parada>{{ 'solicitacoes.status.PARADA' | transloco }}</span>
              } @else if (s.atrasada) {
                <span class="an-badge an-badge-dotted an-badge-danger">{{ 'solicitacoes.status.ATRASADA' | transloco }}</span>
              }
              <span [class]="'an-badge an-badge-dotted ' + classeSolicitacao()">{{ 'solicitacoes.status.' + s.status | transloco }}</span>
            </span>
            <app-tour-ajuda tourId="solicitacao" [passos]="passosTour()" />
            </div>
            <div class="header-actions" data-tour="solic-acoes">
              @if (!fechada()) {
                <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="abrirPrazo()" data-novo-prazo>
                  <app-icon class="ico-info" name="event" [size]="18" />{{ 'solicitacao.prazoMudar' | transloco }}
                </button>
                <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="abrirEncerrar()" data-encerrar>
                  <app-icon class="ico-warning" name="archive" [size]="18" />{{ 'solicitacao.encerrar' | transloco }}
                </button>
              }
              <a class="an-btn an-btn-md an-btn-secondary" [href]="'/api/solicitacoes/' + s.id + '/zip'" download>
                <app-icon class="ico-success" name="download" [size]="18" />{{ 'solicitacao.baixarZip' | transloco }}
              </a>
              <a class="an-btn an-btn-md an-btn-secondary" [href]="'/api/solicitacoes/' + s.id + '/protocolo.pdf'" download>
                <app-icon class="ico-danger" name="description" [size]="18" />{{ 'solicitacao.protocolo' | transloco }}
              </a>
              <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="abrirHistorico()">
                <app-icon class="ico-primary" name="history" [size]="18" />{{ 'solicitacao.historico' | transloco }}
              </button>
            </div>
          </div>
        </header>

        @if (s.arquivosApagadosEm) {
          <p class="an-alert an-alert-info" role="status">
            {{ 'solicitacao.arquivosApagados' | transloco: { data: (s.arquivosApagadosEm | date: 'dd/MM/yyyy') } }}
          </p>
        } @else if (s.apagarEm) {
          <p class="an-alert an-alert-info" role="status">
            {{ 'solicitacao.arquivosSeraoApagados' | transloco: { data: (s.apagarEm | date: 'dd/MM/yyyy') } }}
          </p>
        }

        @if (s.parada) {
          <div class="an-alert an-alert-info stack-sm" role="status" data-parada-aviso>
            <p>{{ 'solicitacao.paradaAviso' | transloco: { dias: diasAtraso() } }}</p>
            <p class="actions">
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="abrirPrazo()">
                <app-icon class="ico-info" name="event" [size]="15" />{{ 'solicitacao.prazoMudar' | transloco }}
              </button>
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="abrirEncerrar()">
                <app-icon class="ico-warning" name="archive" [size]="15" />{{ 'solicitacao.encerrar' | transloco }}
              </button>
            </p>
          </div>
        }

        @if (concluida()) {
          <div class="done-banner done-banner--info" role="status">
            <app-icon name="verified_user" [size]="24" />
            <div><strong>{{ 'solicitacao.concluidaTitulo' | transloco }}</strong>{{ 'solicitacao.concluidaTexto' | transloco }}</div>
          </div>
        } @else if (s.status === 'ENCERRADA') {
          <div class="done-banner done-banner--info" role="status" data-encerrada>
            <app-icon name="archive" [size]="24" />
            <div>
              <strong>{{ 'solicitacao.encerradaTitulo' | transloco }}</strong>{{ 'solicitacao.encerradaTexto' | transloco: { data: (s.encerradaEm | date: 'dd/MM/yyyy'), motivo: s.encerradaMotivo } }}
              <p class="actions">
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="abrirReabrir()" data-reabrir>
                  <app-icon class="ico-primary" name="undo" [size]="15" />{{ 'solicitacao.reabrir' | transloco }}
                </button>
              </p>
            </div>
          </div>
        }

        <div class="grid-2">
          <div class="an-card stack" data-tour="solic-andamento">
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

          <div class="an-card stack" data-tour="solic-link">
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
            @if (!fechada()) {
              <div class="actions">
                @if (s.linkAtivo && !novoLink()) {
                  <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="mostrarLink()">
                    <app-icon name="link" [size]="15" />{{ 'solicitacao.mostrarLink' | transloco }}
                  </button>
                }
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="dialogo.set('novoLink')">
                  <app-icon name="refresh" [size]="15" />{{ 'solicitacao.gerarNovoLink' | transloco }}
                </button>
                @if (s.linkAtivo) {
                  <button class="an-btn an-btn-sm an-btn-danger" type="button" [disabled]="ocupado()" (click)="dialogo.set('revogar')">
                    <app-icon name="block" [size]="15" />{{ 'solicitacao.revogarLink' | transloco }}
                  </button>
                }
                @if (temPendentes()) {
                  <button class="an-btn an-btn-sm an-btn-info" type="button" [disabled]="ocupado()" (click)="abrirAviso(null)">
                    <app-icon name="send" [size]="15" />{{ 'solicitacao.avisarFalta' | transloco }}
                  </button>
                }
              </div>
              <p class="text-sm text-muted">{{ 'solicitacao.linkExplicacao' | transloco }}</p>
            }
          </div>
        </div>

        @if (s.lembretes.length > 0 || s.lembretesPausados) {
          <section class="an-card stack reminders" data-tour="solic-lembretes" aria-labelledby="titulo-lembretes">
            <div class="card-title">
              <h2 id="titulo-lembretes">{{ 'solicitacao.lembretes.titulo' | transloco }}</h2>
              <span [class]="'an-badge an-badge-dotted ' + (s.lembretesPausados ? 'an-badge-warning' : 'an-badge-success')">
                {{ (s.lembretesPausados ? 'solicitacao.lembretes.pausados' : 'solicitacao.lembretes.ativos') | transloco }}
              </span>
            </div>
            <p class="text-sm text-muted">{{ 'solicitacao.lembretes.explicacao' | transloco }}</p>
            <app-reminder-calendar [lembretes]="s.lembretes" [prazo]="s.prazo" />
            <details class="hint-more" data-lembretes-lista>
              <summary>{{ 'solicitacao.lembretes.verEmLista' | transloco }}</summary>
            <ol class="reminders__list">
              @for (l of s.lembretes; track l.ordem) {
                <li class="reminders__row">
                  <span class="reminders__when">{{ l.programadoPara | date: 'dd/MM HH:mm' }}</span>
                  <span class="reminders__what">
                    {{ rotuloPasso(l) }}
                    @if (l.motivo) {
                      <span class="text-muted">· {{ 'solicitacao.lembretes.motivo.' + l.motivo | transloco }}</span>
                    }
                  </span>
                  <span [class]="'an-badge an-badge-dotted ' + classeLembrete(l)">{{ 'solicitacao.lembretes.status.' + l.status | transloco }}</span>
                </li>
              }
            </ol>
            </details>
            @if (!fechada()) {
              <div class="actions">
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="pausarLembretes(!s.lembretesPausados)">
                  <app-icon [name]="s.lembretesPausados ? 'play_arrow' : 'pause'" [size]="15" />
                  {{ (s.lembretesPausados ? 'solicitacao.lembretes.retomar' : 'solicitacao.lembretes.pausar') | transloco }}
                </button>
              </div>
            }
          </section>
        }

        <section class="an-card an-card-flush req-items" aria-labelledby="titulo-itens">
          <header class="req-items__head" data-tour="solic-itens">
            <div class="req-items__title">
              <h2 id="titulo-itens">{{ 'solicitacao.itensTitulo' | transloco }}</h2>
              <p class="text-sm text-muted">
                {{ 'solicitacao.itensResumo' | transloco: { feitos: s.progresso.itensConcluidos, total: s.progresso.itensTotal } }}
                @if (paraRevisar() > 0) {
                  · <strong class="text-info">{{ 'solicitacao.paraRevisar' | transloco: { n: paraRevisar() } }}</strong>
                }
              </p>
              @if (itensPedidos().length > 1) {
                <p class="req-items__toggles">
                  <button class="link-btn" type="button" (click)="abrirTodos(true)">{{ 'solicitacao.expandirTodos' | transloco }}</button>
                  <button class="link-btn" type="button" (click)="abrirTodos(false)">{{ 'solicitacao.recolherTodos' | transloco }}</button>
                </p>
              }
            </div>
            @if (!fechada()) {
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

          @if (temArquivos()) {
            <p class="req-items__note text-sm text-muted" data-sem-antivirus>
              {{ 'solicitacao.semAntivirus' | transloco }}
              <a routerLink="/legal/seguranca">{{ 'solicitacao.semAntivirusLink' | transloco }}</a>
            </p>
          }

          <ul class="req-items__list">
            @for (linha of linhas(); track linha.item.id) {
              @let item = linha.item;
              @if (linha.grupo; as g) {
                <li class="req-group-head" [class.req-group-head--optional]="g.chave === 'opcionais'" [attr.data-grupo]="g.chave">
                  <h3>{{ 'solicitacao.grupo.' + g.chave | transloco }}</h3>
                  <span class="req-group-head__count">{{ 'solicitacao.grupo.prontos' | transloco: { feitos: g.prontos, total: g.total } }}</span>
                  <span class="text-sm text-muted req-group-head__hint">{{ 'solicitacao.grupo.' + g.chave + 'Dica' | transloco }}</span>
                </li>
              }
              <li class="req-item" [class.req-item--ok]="item.status === 'ACEITO'" [class.req-item--fix]="item.status === 'CORRECAO_PEDIDA'"
                  [class.req-item--optional]="!item.obrigatorio" [attr.data-obrigatorio]="item.obrigatorio">
                <button type="button" class="req-item__head" [attr.aria-expanded]="aberto(item)" [attr.aria-controls]="'corpo-' + item.id"
                        (click)="alternar(item)">
                  <span class="row__index" [class.row__index--optional]="!item.obrigatorio" aria-hidden="true">{{ linha.n }}</span>
                  <span class="req-item__title">
                    <span class="row__title">{{ item.titulo }}</span>
                    <span class="req-item__meta" [attr.title]="meta(item)">
                      <span class="req-tag" [class.req-tag--required]="item.obrigatorio" [class.req-tag--optional]="!item.obrigatorio">
                        {{ (item.obrigatorio ? 'solicitacao.obrigatorio' : 'solicitacao.opcional') | transloco }}
                      </span>
                      @if (item.sensivel) {
                        <app-icon name="lock" [size]="14" />
                      }
                      {{ detalheDoItem(item) }}
                    </span>
                  </span>
                  <span [class]="'an-badge an-badge-dotted ' + classeItem(item)">{{ 'solicitacao.statusItem.' + item.status | transloco }}</span>
                  <app-icon class="req-item__chevron" name="keyboard_arrow_down" [size]="20" />
                </button>

                @if (aberto(item)) {
                  <div class="req-item__content" [id]="'corpo-' + item.id">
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
                            @for (arquivo of item.arquivos; track arquivo.id; let a = $index) {
                              <li class="req-file">
                                <span [class]="'req-file__kind req-file__kind--' + categoria(arquivo)" aria-hidden="true">{{ rotulo(arquivo) }}</span>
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
                                  <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="visualizar(item, a)">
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

                    @if (!fechada()) {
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
                          <span class="req-item__hint req-item__hint--ok">
                            <app-icon name="check_circle" [size]="16" />
                            @if (item.decididoPor) {
                              {{ 'solicitacao.aceitoPorEm' | transloco: { nome: item.decididoPor, data: (item.decididoEm | date: 'dd/MM HH:mm') } }}
                            } @else {
                              {{ 'solicitacao.itemAceito' | transloco }}
                            }
                          </span>
                          <button class="an-btn an-btn-md an-btn-ghost" type="button" [disabled]="ocupado()" (click)="reabrir(item)">
                            <app-icon name="undo" [size]="16" />{{ 'solicitacao.desfazerAceite' | transloco }}
                          </button>
                        </div>
                      }
                      @if (item.status === 'PENDENTE' || item.status === 'CORRECAO_PEDIDA') {
                        <div class="req-item__foot">
                          <span class="req-item__hint" [class.req-item__hint--fix]="item.status === 'CORRECAO_PEDIDA'">
                            <app-icon name="schedule" [size]="16" />
                            @if (item.status === 'CORRECAO_PEDIDA' && item.decididoPor) {
                              {{ 'solicitacao.correcaoPorEm' | transloco: { nome: item.decididoPor, data: (item.decididoEm | date: 'dd/MM HH:mm') } }} ·
                            }
                            {{ (item.status === 'PENDENTE' ? 'solicitacao.aguardandoEnvio' : 'solicitacao.aguardandoCliente') | transloco }}
                          </span>
                          <span class="req-item__buttons">
                            @if (item.status === 'PENDENTE' && !item.obrigatorio) {
                              <button class="an-btn an-btn-md an-btn-warning" type="button" [disabled]="ocupado()" (click)="tornarObrigatorio(item)">
                                <app-icon name="flag" [size]="16" />{{ 'solicitacao.tornarObrigatorio' | transloco }}
                              </button>
                            }
                            <button class="an-btn an-btn-md an-btn-info" type="button" [disabled]="ocupado()" (click)="abrirAviso(item)">
                              <app-icon name="send" [size]="16" />{{ 'solicitacao.avisarCliente' | transloco }}
                            </button>
                          </span>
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
                  </div>
                }
              </li>
            }
          </ul>

          @if (!fechada() && itensDisponiveis().length > 0) {
            <div class="req-available">
              <button type="button" class="req-available__head" [attr.aria-expanded]="disponiveisAbertos()" aria-controls="opcionais-disponiveis"
                      (click)="disponiveisAbertos.set(!disponiveisAbertos())">
                <span class="req-available__title">
                  <strong>{{ 'solicitacao.opcionaisDisponiveis' | transloco: { n: itensDisponiveis().length } }}</strong>
                  <span class="text-sm text-muted">{{ 'solicitacao.opcionaisDisponiveisDica' | transloco }}</span>
                </span>
                <app-icon class="req-item__chevron" name="keyboard_arrow_down" [size]="20" />
              </button>
              @if (disponiveisAbertos()) {
                <ul class="req-available__list" id="opcionais-disponiveis">
                  @for (item of itensDisponiveis(); track item.id) {
                    <li class="req-available__item">
                      <span class="req-available__text">
                        <span class="row__title">{{ item.titulo }}</span>
                        @if (item.sensivel) {
                          <span class="item-card__tags"><span><app-icon name="lock" [size]="14" />{{ 'solicitacao.sensivel' | transloco }}</span></span>
                        }
                        @if (item.porQue) {
                          <span class="text-sm text-muted">{{ item.porQue }}</span>
                        }
                      </span>
                      <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="solicitar(item)">
                        <app-icon name="send" [size]="16" />{{ 'solicitacao.solicitarItem' | transloco }}
                      </button>
                    </li>
                  }
                </ul>
              }
            </div>
          }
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
          @case ('prazo') {
            <app-dialog [title]="'solicitacao.prazoTitulo' | transloco" (closed)="dialogo.set(null)">
              <p>{{ 'solicitacao.prazoTexto' | transloco }}</p>
              <div class="an-field">
                <label class="an-field-label" for="novo-prazo">{{ 'solicitacao.prazoNovo' | transloco }}</label>
                <input id="novo-prazo" class="an-input" type="date" [min]="hoje" [max]="prazoMaximo" [value]="novoPrazo()"
                       (input)="novoPrazo.set($any($event.target).value)" />
              </div>
              <p class="actions">
                @for (dias of atalhosPrazo; track dias) {
                  <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="usarAtalhoPrazo(dias)">
                    {{ 'solicitacao.prazoAtalho' | transloco: { dias: dias } }}
                  </button>
                }
              </p>
              <div class="an-field">
                <label class="an-field-label" for="motivo-prazo">{{ 'solicitacao.prazoMotivo' | transloco }}</label>
                <input id="motivo-prazo" class="an-input" maxlength="300" [value]="motivoTexto()"
                       [placeholder]="'solicitacao.prazoMotivoDica' | transloco" (input)="motivoTexto.set($any($event.target).value)" />
              </div>
              <p class="text-sm text-muted">{{ 'solicitacao.prazoEfeitos' | transloco }}</p>
              @if (erroJanela()) {
                <p class="an-alert an-alert-danger" role="alert">{{ erroJanela() }}</p>
              }
              <div dialogActions>
                <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="dialogo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado() || !prazoValido()" (click)="mudarPrazo()" data-confirmar-prazo>
                  <app-icon name="event" [size]="16" />{{ 'solicitacao.prazoConfirmar' | transloco }}
                </button>
              </div>
            </app-dialog>
          }
          @case ('encerrar') {
            <app-dialog [title]="'solicitacao.encerrarTitulo' | transloco" (closed)="dialogo.set(null)">
              <p class="an-alert an-alert-warning" role="alert">{{ 'solicitacao.encerrarAviso' | transloco }}</p>
              <div class="an-field">
                <label class="an-field-label" for="motivo-encerrar">{{ 'solicitacao.encerrarMotivo' | transloco }}</label>
                <input id="motivo-encerrar" class="an-input" maxlength="300" [value]="motivoTexto()"
                       [placeholder]="'solicitacao.encerrarMotivoDica' | transloco" (input)="motivoTexto.set($any($event.target).value)" />
              </div>
              @if (erroJanela()) {
                <p class="an-alert an-alert-danger" role="alert">{{ erroJanela() }}</p>
              }
              <div dialogActions>
                <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="dialogo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                <button class="an-btn an-btn-md an-btn-danger" type="button" [disabled]="ocupado() || !motivoValido()" (click)="encerrarSolicitacao()" data-confirmar-encerrar>
                  <app-icon name="archive" [size]="16" />{{ 'solicitacao.encerrarConfirmar' | transloco }}
                </button>
              </div>
            </app-dialog>
          }
          @case ('reabrir') {
            <app-dialog [title]="'solicitacao.reabrirTitulo' | transloco" (closed)="dialogo.set(null)">
              @if (prazoPassou()) {
                <p>{{ 'solicitacao.reabrirPrazoPassou' | transloco }}</p>
                <div class="an-field">
                  <label class="an-field-label" for="reabrir-prazo">{{ 'solicitacao.prazoNovo' | transloco }}</label>
                  <input id="reabrir-prazo" class="an-input" type="date" [min]="hoje" [max]="prazoMaximo" [value]="novoPrazo()"
                         (input)="novoPrazo.set($any($event.target).value)" />
                </div>
              } @else {
                <p>{{ 'solicitacao.reabrirTexto' | transloco }}</p>
              }
              @if (erroJanela()) {
                <p class="an-alert an-alert-danger" role="alert">{{ erroJanela() }}</p>
              }
              <div dialogActions>
                <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="dialogo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado() || (prazoPassou() && !prazoValido())" (click)="reabrirSolicitacao()" data-confirmar-reabrir>
                  <app-icon name="undo" [size]="16" />{{ 'solicitacao.reabrirConfirmar' | transloco }}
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
                      <span class="text-sm text-muted">· {{ evento.atorNome || ((evento.ator === 'CLIENTE' ? 'solicitacao.atorCliente' : 'solicitacao.atorEscritorio') | transloco) }}</span>
                    </span>
                    <span class="timeline__when">{{ evento.criadoEm | date: 'dd/MM HH:mm' }}</span>
                  </li>
                }
              </ol>
            </app-dialog>
          }
          @case ('avisar') {
            @if (aviso(); as a) {
              <app-dialog variant="medium" [title]="'solicitacao.aviso.titulo' | transloco" (closed)="aviso.set(null); dialogo.set(null)">
                @if (a.intro) {
                  <p class="aviso__intro">{{ a.intro }}</p>
                }
                @if (contato(); as c) {
                  <p class="aviso__para">
                    <strong>{{ 'solicitacao.aviso.para' | transloco: { nome: c.nome } }}</strong>
                    <span class="text-muted">· {{ c.email || telefone(c.telefone) || '—' }}</span>
                  </p>
                  @if (c.recusouMensagens) {
                    <p class="an-alert an-alert-danger" role="alert">{{ 'solicitacao.aviso.recusou' | transloco }}</p>
                  }
                  @if (c.emailInvalido) {
                    <p class="an-alert an-alert-warning" role="alert">{{ 'contatos.emailInvalido' | transloco }}</p>
                  }
                }
                <div class="an-field">
                  <label class="an-field-label" for="aviso-mensagem">{{ 'solicitacao.aviso.mensagem' | transloco }}</label>
                  <textarea id="aviso-mensagem" class="an-input aviso__texto" rows="8" readonly [value]="mensagem()"></textarea>
                </div>
                <label class="check--inline">
                  <input type="checkbox" [checked]="a.incluirLink" [disabled]="!!novoLink() || a.enviando" (change)="alternarLinkAviso()" />
                  {{ 'solicitacao.aviso.incluirLink' | transloco }}
                </label>
                <p class="text-sm text-muted aviso__dica">
                  {{ (novoLink() ? 'solicitacao.aviso.linkJaGerado' : 'solicitacao.aviso.incluirLinkDica') | transloco }}
                </p>
                <p class="text-sm text-muted" data-whatsapp-em-breve>{{ 'comum.whatsappEmBreve' | transloco }}</p>
                @if (a.erro) {
                  <p class="an-alert an-alert-danger" role="alert">{{ a.erro }}</p>
                }
                <div dialogActions>
                  <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="dialogo.set(null); aviso.set(null)">{{ 'comum.cancelar' | transloco }}</button>
                  <span class="dlg__spacer"></span>
                  <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="a.enviando" (click)="copiarAviso()">
                    <app-icon [name]="avisoCopiado() ? 'check' : 'content_copy'" [size]="16" />{{ (avisoCopiado() ? 'solicitacao.aviso.copiada' : 'solicitacao.aviso.copiar') | transloco }}
                  </button>
                  <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="a.enviando || !podeWhatsapp()" (click)="abrirWhatsapp()"
                          [attr.title]="(podeWhatsapp() || contato()?.recusouMensagens ? '' : 'solicitacao.aviso.semTelefone') | transloco">
                    <app-icon name="chat" [size]="16" />{{ 'solicitacao.aviso.whatsapp' | transloco }}
                  </button>
                  <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="a.enviando || !podeEmail()" (click)="enviarEmail()"
                          [attr.title]="(podeEmail() || contato()?.recusouMensagens ? '' : 'solicitacao.aviso.semEmail') | transloco">
                    <app-icon name="send" [size]="16" />{{ 'solicitacao.aviso.email' | transloco }}
                  </button>
                </div>
              </app-dialog>
            }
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
  private readonly clientsApi = inject(ClientsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly i18n = inject(TranslocoService);

  protected readonly solicitacao = signal<Solicitacao | null>(null);
  protected readonly passosTour = computed(() => {
    const s = this.solicitacao();
    const comLembretes = !!s && (s.lembretes.length > 0 || s.lembretesPausados);
    return PASSOS_TOUR.filter((p) => !p.alvo?.includes('solic-lembretes') || comLembretes);
  });
  protected readonly novoLink = signal<SolicitacaoComLink | null>(null);
  protected readonly erro = signal('');
  protected readonly sucesso = signal('');
  protected readonly ocupado = signal(false);
  protected readonly copiado = signal(false);
  protected readonly corrigindo = signal<string | null>(null);
  protected readonly dialogo = signal<Janela | null>(null);
  protected readonly visualizacao = signal<Visualizacao | null>(null);
  /** Acordeão dos itens: o que a pessoa abriu ou fechou. Sem marca, o item abre, menos os já aceitos (começam fechados). */
  protected readonly expandido = signal<Record<string, boolean>>({});
  protected readonly disponiveisAbertos = signal(false);
  protected readonly aviso = signal<Aviso | null>(null);
  protected readonly avisoCopiado = signal(false);
  protected readonly contato = signal<Contato | null>(null);

  protected readonly classeSolicitacao = computed(() => {
    const s = this.solicitacao();
    return s ? classeStatusSolicitacao(s.status) : '';
  });
  protected readonly percentual = computed(() => {
    const p = this.solicitacao()?.progresso;
    return p && p.obrigatoriosTotal > 0 ? Math.round((p.obrigatoriosConcluidos / p.obrigatoriosTotal) * 100) : 0;
  });
  protected readonly eventos = computed(() => [...(this.solicitacao()?.eventos ?? [])].reverse());
  protected readonly concluida = computed(() => this.solicitacao()?.status === 'CONCLUIDA');
  /** Concluída ou encerrada sem conclusão: nada mais se edita (encerrada ainda dá para reabrir). */
  protected readonly fechada = computed(() => this.concluida() || this.solicitacao()?.status === 'ENCERRADA');

  // --------------------------------------------------------------- novo prazo, encerrar e reabrir

  protected readonly hoje = isoDe(new Date());
  protected readonly prazoMaximo = somarDias(this.hoje, PRAZO_MAXIMO_DIAS);
  protected readonly atalhosPrazo = [7, 15, 30];
  protected readonly novoPrazo = signal('');
  /** O motivo digitado na janela aberta: opcional ao mudar o prazo, obrigatório ao encerrar. */
  protected readonly motivoTexto = signal('');
  protected readonly erroJanela = signal('');
  protected readonly diasAtraso = computed(() => {
    const s = this.solicitacao();
    return s ? Math.max(0, diasEntre(s.prazo, this.hoje)) : 0;
  });
  protected readonly prazoPassou = computed(() => {
    const s = this.solicitacao();
    return !!s && s.prazo < this.hoje;
  });
  protected readonly prazoValido = computed(() => prazoPermitido(this.novoPrazo(), this.hoje, this.prazoMaximo));
  protected readonly motivoValido = computed(() => this.motivoTexto().trim().length >= 3);
  /** Itens que o cliente recebeu e os opcionais que ainda ficaram de fora do pedido. */
  protected readonly itensPedidos = computed(() => (this.solicitacao()?.itens ?? []).filter((i) => i.solicitado));
  protected readonly itensDisponiveis = computed(() => (this.solicitacao()?.itens ?? []).filter((i) => !i.solicitado));
  /**
   * Os itens pedidos em duas faixas, como o cliente os vê: primeiro os obrigatórios, depois os opcionais. Quando há as duas, cada faixa
   * abre com um cabeçalho (nome, quantos estão prontos e o que significa); o número do item segue contando de um ao outro.
   */
  protected readonly linhas = computed(() => {
    const todos = this.itensPedidos();
    const obrigatorios = todos.filter((i) => i.obrigatorio);
    const opcionais = todos.filter((i) => !i.obrigatorio);
    const duas = obrigatorios.length > 0 && opcionais.length > 0;
    const grupo = (chave: 'obrigatorios' | 'opcionais', itens: ItemSolicitacao[]) => ({
      chave,
      total: itens.length,
      prontos: itens.filter((i) => i.status === 'ACEITO' || i.status === 'NAO_SE_APLICA').length,
    });
    return [...obrigatorios, ...opcionais].map((item, i) => ({
      item,
      n: i + 1,
      grupo: duas ? (i === 0 ? grupo('obrigatorios', obrigatorios) : i === obrigatorios.length ? grupo('opcionais', opcionais) : null) : null,
    }));
  });
  /** Há algum arquivo do cliente nesta solicitação (o aviso "sem antivírus" só faz sentido com arquivo). */
  protected readonly temArquivos = computed(() => this.itensPedidos().some((i) => i.arquivos.length > 0));
  protected readonly temEnviados = computed(() => this.itensPedidos().some((i) => i.status === 'ENVIADO'));
  protected readonly temPendentes = computed(() => this.itensPedidos().some((i) => this.esperaCliente(i)));
  /** Itens que o cliente respondeu e o escritório ainda não conferiu. */
  protected readonly paraRevisar = computed(() => this.itensPedidos().filter((i) => this.podeDecidir(i)).length);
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

  // ------------------------------------------------------------------ aviso ao cliente

  protected readonly podeEmail = computed(() => {
    const c = this.contato();
    return !!c && !c.recusouMensagens && !c.emailInvalido && !!c.email;
  });
  protected readonly podeWhatsapp = computed(() => {
    const c = this.contato();
    return !!c && !c.recusouMensagens && !!c.telefone?.replace(/\D/g, '');
  });
  /** O texto que vai por e-mail, WhatsApp ou cópia: só o que falta (um item, ou todos) e, se pedido, o link. */
  protected readonly mensagem = computed(() => {
    const a = this.aviso();
    const s = this.solicitacao();
    if (!a || !s) return '';
    const t = (chave: string, params?: Record<string, unknown>) => this.i18n.translate('solicitacao.aviso.' + chave, params);
    const nome = this.contato()?.nome ?? s.contatoNome;
    const itens = a.itemId ? s.itens.filter((i) => i.id === a.itemId) : this.itensPedidos().filter((i) => this.esperaCliente(i));
    const linhas: string[] = [];
    if (itens.length === 1) {
      const item = itens[0];
      linhas.push(
        item.status === 'CORRECAO_PEDIDA' && item.motivoCorrecao
          ? t('msgItemCorrecao', { nome, item: item.titulo, titulo: s.titulo, motivo: item.motivoCorrecao })
          : t('msgItem', { nome, item: item.titulo, titulo: s.titulo }),
      );
    } else {
      linhas.push(t('msgItens', { nome, titulo: s.titulo }));
      itens.forEach((i) => linhas.push(` - ${i.titulo}${i.obrigatorio ? '' : ' (opcional)'}`));
    }
    linhas.push('', a.incluirLink ? t('msgComLink', { link: this.novoLink()?.link ?? t('linkNovoAqui') }) : t('msgSemLink'), '', t('msgFim'));
    return linhas.join('\n');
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

  /** O item está esperando o cliente: nada enviado ainda ou correção pedida. */
  private esperaCliente(item: ItemSolicitacao): boolean {
    return item.status === 'PENDENTE' || item.status === 'CORRECAO_PEDIDA';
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

  protected categoria(arquivo: ArquivoSolicitacao): string {
    return categoriaArquivo(arquivo);
  }

  protected rotulo(arquivo: ArquivoSolicitacao): string {
    return rotuloTipo(arquivo);
  }

  protected telefone(valor: string | null): string {
    return formatarTelefone(valor);
  }

  // ------------------------------------------------------------------------ acordeão

  protected aberto(item: ItemSolicitacao): boolean {
    return this.expandido()[item.id] ?? item.status !== 'ACEITO';
  }

  protected alternar(item: ItemSolicitacao): void {
    this.expandido.update((mapa) => ({ ...mapa, [item.id]: !this.aberto(item) }));
  }

  protected abrirTodos(abrir: boolean): void {
    this.expandido.set(Object.fromEntries(this.itensPedidos().map((i) => [i.id, abrir])));
  }

  /**
   * A linha de detalhes ao lado do título, numa linha só: obrigatório ou opcional e, com o item fechado, o que o cliente mandou
   * e quem aceitou (ou pediu a correção).
   */
  protected meta(item: ItemSolicitacao): string {
    return [this.i18n.translate(item.obrigatorio ? 'solicitacao.obrigatorio' : 'solicitacao.opcional'), this.detalheDoItem(item)].filter(Boolean).join(' · ');
  }

  /** O resto da linha de detalhes, sem o "obrigatório/opcional" (que é uma etiqueta à parte, bem visível). */
  protected detalheDoItem(item: ItemSolicitacao): string {
    const partes: string[] = [];
    if (!this.aberto(item)) {
      const resumo = this.resumo(item);
      if (resumo) partes.push(resumo);
      if (item.decididoPor) {
        partes.push(this.i18n.translate(item.status === 'ACEITO' ? 'solicitacao.aceitoPor' : 'solicitacao.correcaoPor', { nome: item.decididoPor }));
      }
    }
    return partes.join(' · ');
  }

  /** O que sobra à vista quando o item está fechado: o que o cliente mandou, em poucas palavras. */
  protected resumo(item: ItemSolicitacao): string {
    if (item.arquivos.length > 0) {
      return item.arquivos.length === 1
        ? this.i18n.translate('solicitacao.resumoUmArquivo')
        : this.i18n.translate('solicitacao.resumoArquivos', { n: item.arquivos.length });
    }
    if (item.status === 'NAO_SE_APLICA') return item.motivoNaoSeAplica ?? '';
    if (item.respostaTexto) return item.respostaTexto.length > 60 ? item.respostaTexto.slice(0, 59) + '…' : item.respostaTexto;
    if (item.respostaValor !== null) return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.respostaValor);
    if (item.respostaData) return item.respostaData.split('-').reverse().join('/');
    if (item.respostaSimNao !== null) return this.i18n.translate(item.respostaSimNao ? 'solicitacao.sim' : 'solicitacao.nao');
    return '';
  }

  /**
   * Guarda a solicitação nova que veio do servidor. Um item que acabou de ser aceito se fecha sozinho (já está resolvido) e um
   * aceite desfeito volta a abrir; o resto do que a pessoa abriu ou fechou fica como estava.
   */
  private atualizar(nova: Solicitacao): void {
    const antes = this.solicitacao();
    if (antes) {
      const mapa = { ...this.expandido() };
      for (const item of nova.itens) {
        const anterior = antes.itens.find((i) => i.id === item.id);
        if (!anterior) continue;
        if (anterior.status !== 'ACEITO' && item.status === 'ACEITO') mapa[item.id] = false;
        else if (anterior.status === 'ACEITO' && item.status !== 'ACEITO') mapa[item.id] = true;
      }
      this.expandido.set(mapa);
    }
    this.solicitacao.set(nova);
  }

  // ------------------------------------------------------------------------ histórico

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
      case 'PRAZO_ALTERADO':
      case 'REABERTA':
        return 'timeline__dot--info';
      case 'ENCERRADA':
      case 'LINK_RENOVADO':
      case 'LINK_REVOGADO':
      case 'EMAIL_DEVOLVIDO':
      case 'RECLAMACAO_RECEBIDA':
      case 'LEMBRETES_PAUSADOS':
      case 'CORRECAO_PEDIDA':
      case 'ARQUIVO_REJEITADO':
      case 'ITEM_TORNADO_OBRIGATORIO':
        return 'timeline__dot--warn';
      default:
        return '';
    }
  }

  /** Complemento do evento: o item, o arquivo ou o motivo. */
  protected detalhe(evento: EventoSolicitacao): string {
    const d = evento.detalhes;
    if (evento.tipo === 'PRAZO_ALTERADO') {
      const trecho = `${dataBr(String(d['anterior'] ?? ''))} → ${dataBr(String(d['novo'] ?? ''))}`;
      return typeof d['motivo'] === 'string' && d['motivo'] ? `${trecho} · ${d['motivo']}` : trecho;
    }
    if (evento.tipo === 'ENCERRADA') {
      return typeof d['motivo'] === 'string' ? d['motivo'] : '';
    }
    if (evento.tipo === 'REABERTA') {
      return typeof d['prazo'] === 'string' ? this.i18n.translate('solicitacao.reabertaPrazo', { data: dataBr(d['prazo']) }) : '';
    }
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

  // ------------------------------------------------------------------------- lembretes

  /** "Ao criar a solicitação", "2 dias depois de criar", "1 dia antes do prazo"... */
  protected rotuloPasso(lembrete: Lembrete): string {
    return rotuloPasso(lembrete, (chave, params) => this.i18n.translate(chave, params));
  }

  protected classeLembrete(lembrete: Lembrete): string {
    return classeStatusLembrete(lembrete.status);
  }

  protected pausarLembretes(pausar: boolean): Promise<void> {
    return this.executar(async () => this.atualizar(await this.api.pauseReminders(this.solicitacao()!.id, pausar)));
  }

  // --------------------------------------------------------------------- conferência

  protected abrirCorrecao(item: ItemSolicitacao): void {
    this.corrigindo.set(item.id);
  }

  protected aceitar(item: ItemSolicitacao): Promise<void> {
    return this.executar(async () => this.atualizar(await this.api.acceptItem(this.solicitacao()!.id, item.id)));
  }

  protected reabrir(item: ItemSolicitacao): Promise<void> {
    return this.executar(async () => this.atualizar(await this.api.reopenItem(this.solicitacao()!.id, item.id)));
  }

  protected pedirCorrecao(item: ItemSolicitacao, motivo: string): Promise<void> {
    return this.executar(async () => {
      this.atualizar(await this.api.requestCorrection(this.solicitacao()!.id, item.id, motivo));
      this.corrigindo.set(null);
    });
  }

  protected aceitarTodos(): Promise<void> {
    return this.executar(async () => this.atualizar(await this.api.acceptAll(this.solicitacao()!.id)));
  }

  protected concluir(): Promise<void> {
    return this.executar(async () => this.atualizar(await this.api.conclude(this.solicitacao()!.id)));
  }

  // ------------------------------------------------------- novo prazo, encerrar e reabrir

  protected abrirPrazo(): void {
    const s = this.solicitacao()!;
    this.novoPrazo.set(s.prazo >= this.hoje ? s.prazo : somarDias(this.hoje, 7));
    this.motivoTexto.set('');
    this.erroJanela.set('');
    this.dialogo.set('prazo');
  }

  protected usarAtalhoPrazo(dias: number): void {
    this.novoPrazo.set(somarDias(this.hoje, dias));
  }

  protected abrirEncerrar(): void {
    this.motivoTexto.set('');
    this.erroJanela.set('');
    this.dialogo.set('encerrar');
  }

  protected abrirReabrir(): void {
    this.novoPrazo.set(this.prazoPassou() ? somarDias(this.hoje, 7) : this.solicitacao()!.prazo);
    this.erroJanela.set('');
    this.dialogo.set('reabrir');
  }

  protected mudarPrazo(): Promise<void> {
    return this.executarNaJanela(async () => {
      this.atualizar(await this.api.changeDeadline(this.solicitacao()!.id, this.novoPrazo(), this.motivoTexto().trim() || null));
      this.sucesso.set(this.i18n.translate('solicitacao.prazoMudadoMsg'));
    });
  }

  protected encerrarSolicitacao(): Promise<void> {
    return this.executarNaJanela(async () => {
      this.atualizar(await this.api.close(this.solicitacao()!.id, this.motivoTexto().trim()));
      this.sucesso.set(this.i18n.translate('solicitacao.encerradaMsg'));
    });
  }

  protected reabrirSolicitacao(): Promise<void> {
    return this.executarNaJanela(async () => {
      this.atualizar(await this.api.reopen(this.solicitacao()!.id, this.prazoPassou() ? this.novoPrazo() : null));
      this.sucesso.set(this.i18n.translate('solicitacao.reabertaMsg'));
    });
  }

  /** Como {@link executar}, mas o erro aparece dentro da janela (que só fecha quando deu certo), para a pessoa corrigir e tentar de novo. */
  private async executarNaJanela(acao: () => Promise<void>): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    this.sucesso.set('');
    this.erroJanela.set('');
    try {
      await acao();
      this.dialogo.set(null);
    } catch (error) {
      this.erroJanela.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }

  /** Pede ao cliente um opcional que ficou de fora e oferece avisá-lo (ele só vê o item ao abrir o link de novo). */
  protected solicitar(item: ItemSolicitacao): Promise<void> {
    return this.executar(async () => {
      this.atualizar(await this.api.requestOptional(this.solicitacao()!.id, item.id));
      this.sucesso.set(this.i18n.translate('solicitacao.itemSolicitadoMsg', { item: item.titulo }));
      await this.abrirAviso(item, this.i18n.translate('solicitacao.aviso.introSolicitado'));
    });
  }

  /** Um opcional pendente passa a obrigatório (a solicitação deixa de estar completa) e oferece avisar o cliente. */
  protected tornarObrigatorio(item: ItemSolicitacao): Promise<void> {
    return this.executar(async () => {
      this.atualizar(await this.api.makeRequired(this.solicitacao()!.id, item.id));
      this.sucesso.set(this.i18n.translate('solicitacao.itemObrigatorioMsg', { item: item.titulo }));
      await this.abrirAviso(item, this.i18n.translate('solicitacao.aviso.introObrigatorio'));
    });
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
      this.atualizar(resultado.solicitacao);
    });
  }

  /** Mostra (e deixa copiar) o link que o cliente já tem; nada é invalidado. */
  protected mostrarLink(): Promise<void> {
    return this.executar(async () => {
      this.novoLink.set(await this.api.currentLink(this.solicitacao()!.id));
      this.copiado.set(false);
    });
  }

  protected revogar(): Promise<void> {
    return this.executar(async () => {
      this.novoLink.set(null);
      this.atualizar(await this.api.revokeLink(this.solicitacao()!.id));
    });
  }

  protected async copiar(link: string): Promise<void> {
    await navigator.clipboard.writeText(link);
    this.copiado.set(true);
  }

  // ------------------------------------------------------------------ avisar o cliente

  /** Abre o aviso de um item (ou, sem item, de tudo o que falta) e carrega o contato para saber por onde dá para avisar. */
  protected async abrirAviso(item: ItemSolicitacao | null, intro = ''): Promise<void> {
    const s = this.solicitacao()!;
    this.aviso.set({ itemId: item?.id ?? null, intro, incluirLink: !!this.novoLink(), enviando: false, erro: '' });
    this.avisoCopiado.set(false);
    this.dialogo.set('avisar');
    if (!this.novoLink() && s.linkAtivo) {
      // o link que o cliente já tem vai na mensagem por padrão, sem trocar nada; só links de versão antiga ficam de fora
      try {
        this.novoLink.set(await this.api.currentLink(s.id));
        this.mudarAviso({ incluirLink: true });
      } catch {
        // sem link refeito: a pessoa decide se gera um novo
      }
    }
    if (this.contato()?.id !== s.contatoId) {
      this.contato.set(null);
      try {
        this.contato.set((await this.clientsApi.get(s.clienteId)).contatos.find((c) => c.id === s.contatoId) ?? null);
      } catch (error) {
        this.mudarAviso({ erro: (error as ApiError).detail });
      }
    }
  }

  protected alternarLinkAviso(): void {
    this.mudarAviso({ incluirLink: !this.aviso()?.incluirLink });
  }

  /** Se a mensagem leva o link e ele ainda não está na tela, busca o atual; só gera um novo se o atual for de versão antiga. */
  private async garantirLink(): Promise<void> {
    if (!this.aviso()?.incluirLink || this.novoLink()) {
      return;
    }
    const id = this.solicitacao()!.id;
    try {
      this.novoLink.set(await this.api.currentLink(id));
    } catch (error) {
      if ((error as ApiError).code !== 'LINK_NAO_RECUPERAVEL') {
        throw error;
      }
      const resultado = await this.api.renewLink(id);
      this.novoLink.set(resultado);
      this.atualizar(resultado.solicitacao);
    }
    this.copiado.set(false);
  }

  protected copiarAviso(): Promise<void> {
    return this.executarAviso(async () => {
      await this.garantirLink();
      await navigator.clipboard.writeText(this.mensagem());
      this.avisoCopiado.set(true);
    });
  }

  protected abrirWhatsapp(): Promise<void> {
    return this.executarAviso(async () => {
      await this.garantirLink();
      const digitos = this.contato()?.telefone?.replace(/\D/g, '');
      window.open(`https://wa.me/${digitos}?text=${encodeURIComponent(this.mensagem())}`, '_blank', 'noopener');
    });
  }

  protected enviarEmail(): Promise<void> {
    return this.executarAviso(async () => {
      await this.garantirLink();
      const a = this.aviso()!;
      const atual = this.novoLink();
      const resultado = await this.api.notifyClient(this.solicitacao()!.id, {
        itemId: a.itemId,
        link: a.incluirLink && atual ? atual.link : null,
        novoLink: false,
      });
      this.atualizar(resultado.solicitacao);
      this.sucesso.set(this.i18n.translate('solicitacao.avisoEnviadoMsg', { email: this.contato()?.email ?? '' }));
      this.aviso.set(null);
      this.dialogo.set(null);
    });
  }

  private mudarAviso(parte: Partial<Aviso>): void {
    const atual = this.aviso();
    if (atual) this.aviso.set({ ...atual, ...parte });
  }

  private async executarAviso(acao: () => Promise<void>): Promise<void> {
    this.mudarAviso({ enviando: true, erro: '' });
    try {
      await acao();
    } catch (error) {
      this.mudarAviso({ erro: (error as ApiError).detail ?? String(error) });
    } finally {
      this.mudarAviso({ enviando: false });
    }
  }

  private async executar(acao: () => Promise<void>): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    this.sucesso.set('');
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
