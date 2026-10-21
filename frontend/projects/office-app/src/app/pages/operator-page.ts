import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ErrosOperador, EscritorioOperador, FunilOperador, OperatorApi, ResumoOperador } from '../core/api';

const STORAGE_KEY = 'temandei.operador.token';

/**
 * Painel de quem opera o serviço (fora do login dos escritórios): escritórios, assinaturas, uso, erros e funil. Entra com um token
 * próprio, guardado só na aba (sessionStorage). Mostra números e metadados, nunca conteúdo: nada de clientes finais, títulos de
 * solicitação, arquivos ou respostas.
 */
@Component({
  selector: 'app-operator-page',
  imports: [TranslocoPipe, DatePipe, CurrencyPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="operator">
      <header class="page-header page-header--split">
        <div class="page-header__text">
          <h1>{{ 'operador.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'operador.subtitulo' | transloco }}</p>
        </div>
        @if (ativo()) {
          <div class="actions">
            <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="carregando()" (click)="carregar()"><app-icon name="refresh" [size]="16" />{{ 'operador.atualizar' | transloco }}</button>
            <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="sair()">{{ 'comum.sair' | transloco }}</button>
          </div>
        }
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      @if (!ativo()) {
        <form class="an-card stack operator__login" (submit)="$event.preventDefault(); entrar()">
          <div class="an-field">
            <label class="an-field-label" for="op-token">{{ 'operador.token' | transloco }}</label>
            <input id="op-token" class="an-input" type="password" autocomplete="off" [value]="rascunho()" (input)="rascunho.set($any($event.target).value)" />
            <span class="an-field-hint">{{ 'operador.tokenDica' | transloco }}</span>
          </div>
          <div class="actions"><button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="!rascunho()">{{ 'operador.entrar' | transloco }}</button></div>
        </form>
      } @else {
        @if (resumo(); as r) {
          <div class="kpis">
            <div class="an-card kpi"><span class="kpi__n">{{ r.escritorios }}</span><span class="text-muted">{{ 'operador.escritorios' | transloco }}</span></div>
            <div class="an-card kpi"><span class="kpi__n">{{ r.porAssinatura['ATIVA'] ?? 0 }}</span><span class="text-muted">{{ 'operador.pagantes' | transloco }}</span></div>
            <div class="an-card kpi"><span class="kpi__n">{{ r.porAssinatura['TRIAL'] ?? 0 }}</span><span class="text-muted">{{ 'operador.emTrial' | transloco }}</span></div>
            <div class="an-card kpi"><span class="kpi__n">{{ r.porAssinatura['ATRASADA'] ?? 0 }}</span><span class="text-muted">{{ 'operador.atrasadas' | transloco }}</span></div>
            <div class="an-card kpi"><span class="kpi__n">{{ r.cancelados }}</span><span class="text-muted">{{ 'operador.cancelados' | transloco }}</span></div>
            <div class="an-card kpi"><span class="kpi__n">{{ r.mrrCentavos / 100 | currency: 'BRL' }}</span><span class="text-muted">{{ 'operador.receitaMensal' | transloco }}</span></div>
            <div class="an-card kpi"><span class="kpi__n">{{ r.trialsVencendoEm3Dias }}</span><span class="text-muted">{{ 'operador.trialsVencendo' | transloco }}</span></div>
            <div class="an-card kpi"><span class="kpi__n">{{ gb(r.armazenamentoTotalBytes) }}</span><span class="text-muted">{{ 'operador.armazenamento' | transloco }}</span></div>
          </div>
        }

        @if (funil(); as f) {
          <div class="an-card stack">
            <h2>{{ 'operador.funil' | transloco }}</h2>
            @for (etapa of etapas(f); track etapa.chave) {
              <div class="funnel__row">
                <span class="funnel__label">{{ 'operador.etapa.' + etapa.chave | transloco }}</span>
                <div class="an-progress-track"><div class="an-progress-fill" [style.width.%]="etapa.pct"></div></div>
                <span class="funnel__n">{{ etapa.n }}</span>
              </div>
            }
          </div>
        }

        @if (erros(); as e) {
          <div class="an-card stack">
            <h2>{{ 'operador.erros' | transloco }}</h2>
            <dl class="summary-list">
              <div><dt>{{ 'operador.errosGateway' | transloco }}</dt><dd>{{ e.eventosDoGatewayComErro }}</dd></div>
              <div><dt>{{ 'operador.webhooksNaFila' | transloco }}</dt><dd>{{ e.webhooksNaFila }}@if (e.idadeDoMaisAntigoSegundos !== null) { · {{ 'operador.maisAntigo' | transloco: { s: e.idadeDoMaisAntigoSegundos } }} }</dd></div>
              <div><dt>{{ 'operador.enviosComFalha' | transloco }}</dt><dd>{{ e.envios7DiasComFalha }}</dd></div>
              <div><dt>{{ 'operador.lembretesComFalha' | transloco }}</dt><dd>{{ e.lembretesComFalha }}</dd></div>
            </dl>
            @if (e.recentes.length > 0) {
              <ul class="plain-list">
                @for (item of e.recentes; track $index) {
                  <li class="plain-list__row"><span class="text-muted mono">{{ item.quando | date: 'dd/MM HH:mm' }}</span><span>{{ item.origem }} · {{ item.tipo }}</span><span class="text-muted">{{ item.detalhe }}</span></li>
                }
              </ul>
            } @else {
              <p class="text-muted">{{ 'operador.semErros' | transloco }}</p>
            }
          </div>
        }

        <div class="an-card an-card-flush an-table-wrap">
          <table class="an-table">
            <thead>
              <tr>
                <th>{{ 'operador.col.escritorio' | transloco }}</th>
                <th>{{ 'operador.col.plano' | transloco }}</th>
                <th>{{ 'operador.col.assinatura' | transloco }}</th>
                <th>{{ 'operador.col.usuarios' | transloco }}</th>
                <th>{{ 'operador.col.clientes' | transloco }}</th>
                <th>{{ 'operador.col.armazenamento' | transloco }}</th>
                <th>{{ 'operador.col.solicitacoes' | transloco }}</th>
                <th>{{ 'operador.col.atividade' | transloco }}</th>
              </tr>
            </thead>
            <tbody>
              @for (o of escritorios(); track o.id) {
                <tr>
                  <td>{{ o.nome }} @if (o.cancelado) { <span class="an-badge an-badge-dotted an-badge-danger">{{ 'operador.cancelado' | transloco }}</span> }</td>
                  <td>{{ o.plano }}</td>
                  <td>{{ o.assinatura }}</td>
                  <td>{{ o.usuarios }}</td>
                  <td>{{ o.clientesAtivosNoMes }}</td>
                  <td>{{ gb(o.armazenamentoBytes) }}</td>
                  <td>{{ o.solicitacoes }}</td>
                  <td>{{ o.ultimaAtividade ? (o.ultimaAtividade | date: 'dd/MM/yyyy HH:mm') : '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </main>
  `,
})
export class OperatorPage implements OnInit {
  private readonly api = inject(OperatorApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly rascunho = signal('');
  protected readonly token = signal('');
  protected readonly erro = signal('');
  protected readonly carregando = signal(false);
  protected readonly resumo = signal<ResumoOperador | null>(null);
  protected readonly escritorios = signal<EscritorioOperador[]>([]);
  protected readonly erros = signal<ErrosOperador | null>(null);
  protected readonly funil = signal<FunilOperador | null>(null);
  protected readonly ativo = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      const guardado = sessionStorage.getItem(STORAGE_KEY);
      if (guardado) {
        this.token.set(guardado);
        this.ativo.set(true);
        await this.carregar();
      }
    } catch {
      // sem sessionStorage: a pessoa digita o token de novo
    }
  }

  protected async entrar(): Promise<void> {
    this.token.set(this.rascunho().trim());
    this.ativo.set(true);
    await this.carregar();
  }

  protected sair(): void {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // nada a limpar
    }
    this.token.set('');
    this.rascunho.set('');
    this.ativo.set(false);
    this.resumo.set(null);
    this.escritorios.set([]);
    this.erros.set(null);
    this.funil.set(null);
  }

  protected async carregar(): Promise<void> {
    this.carregando.set(true);
    this.erro.set('');
    try {
      const token = this.token();
      const [resumo, escritorios, erros, funil] = await Promise.all([
        this.api.summary(token),
        this.api.offices(token),
        this.api.errors(token),
        this.api.funnel(token),
      ]);
      this.resumo.set(resumo);
      this.escritorios.set(escritorios);
      this.erros.set(erros);
      this.funil.set(funil);
      try {
        sessionStorage.setItem(STORAGE_KEY, token);
      } catch {
        // seguem funcionando sem guardar
      }
    } catch (error) {
      const e = error as ApiError;
      this.erro.set(e.status === 401 ? this.i18n.translate('operador.tokenInvalido') : e.status === 404 ? this.i18n.translate('operador.desligado') : e.detail);
      this.sair();
    } finally {
      this.carregando.set(false);
    }
  }

  protected etapas(f: FunilOperador): { chave: string; n: number; pct: number }[] {
    const lista: [string, number][] = [
      ['listaDeEspera', f.listaDeEspera],
      ['cadastros', f.cadastros],
      ['comCliente', f.comCliente],
      ['comSolicitacao', f.comSolicitacao],
      ['comClienteQueCompletou', f.comClienteQueCompletou],
      ['comSolicitacaoConcluida', f.comSolicitacaoConcluida],
      ['pagantes', f.pagantes],
    ];
    const max = Math.max(1, ...lista.map(([, n]) => n));
    return lista.map(([chave, n]) => ({ chave, n, pct: Math.round((n / max) * 100) }));
  }

  protected gb(bytes: number): string {
    const mb = bytes / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(1).replace('.', ',')} GB` : `${Math.round(mb)} MB`;
  }
}
